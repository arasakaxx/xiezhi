import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { change, replay, replayRuns, pack, verify, summarize } from '../app/core.js';
import { describe, axisPositions, sessionGap, pasteKinds } from '../app/analysis.js';
import { readTask, ruleMatch, purposes } from '../app/task.js';
import { report } from '../app/presentation.js';
import { replayPlayer } from '../app/core.js';
import { examples } from '../scripts/samples.mjs';

test('5,000 deterministic random editing sequences reproduce every intermediate state', () => {
  let seed = 0x43f01ca;
  function random(n) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  }
  const additions = ['雨', '𠮷', '😀', '乙', 'word', '\n', ' ', '雨雨', 'e\u0301', '在', ''];
  for (let i = 0; i < 5000; i++) {
    let expected = '';
    const log = [];
    for (let j = 0; j < 20; j++) {
      const list = Array.from(expected),
        a = random(list.length + 1),
        b = a + random(list.length - a + 1);
      const pos = list.slice(0, a).join('').length,
        end = list.slice(0, b).join('').length;
      const add = additions[random(additions.length)];
      const next = list.slice(0, a).join('') + add + list.slice(b).join('');
      const diff = change(expected, next, j % 2 ? [pos, end] : null);
      log.push({ type: 'edit', source: j % 4 ? 'type' : 'paste', ...diff });
      expected = next;
      assert.equal(replay(log), expected);
    }
    assert.equal(
      replayRuns(log, log.length)
        .map((r) => r.text)
        .join(''),
      expected,
    );
  }
});
test('selected occurrence stays anchored even for identical paste or repeated text', () => {
  assert.deepEqual(change('甲甲甲', '甲甲', [1, 2]), { pos: 1, removed: '甲', added: '' });
  assert.deepEqual(change('甲甲甲', '甲甲甲', [1, 2]), { pos: 1, removed: '甲', added: '甲' });
  assert.deepEqual(change('a😀b', 'a😁b'), { pos: 1, removed: '😀', added: '😁' });
});
const samples = await examples();
const edit = (pos, removed, added, source = 'type', at = 0) => ({
  type: 'edit',
  pos,
  removed,
  added,
  source,
  at,
});
const small = await pack({
  id: 'fixture',
  title: '手算',
  synthetic: true,
  text: '甲雨',
  log: [
    { type: 'start', at: 0 },
    edit(0, '', '甲乙', 'type', 1000),
    edit(1, '乙', '雨', 'paste', 3000),
    { type: 'declaration', at: 4000, tool: '詞典', purpose: '翻譯', note: '比較譯名' },
    { type: 'end', at: 5000 },
  ],
});
test('generated files match the shipped packages and all eleven originals pass', async () => {
  for (const p of samples) {
    assert.deepEqual(
      JSON.parse(
        await readFile(new URL('../dist/samples/' + p.id + '.xiezhi.json', import.meta.url)),
      ),
      p,
    );
    assert.equal((await verify(p)).ok, p.id !== 'tampered');
  }
});
test('one-character modification at every log position or stored hash is detected', async () => {
  const p = small;
  for (let i = 0; i < p.log.length; i++) {
    const edited = structuredClone(p),
      e = edited.log[i];
    if (e.type === 'edit') e.added += '乙';
    else if (e.type === 'declaration') e.note += '乙';
    else e.at += 1;
    assert.equal((await verify(edited)).hashOK, false);
    const broken = structuredClone(p);
    broken.integrity.blocks[i] = broken.integrity.blocks[i].replace(/^./, (c) =>
      c === '0' ? '1' : '0',
    );
    assert.equal((await verify(broken)).hashOK, false);
  }
});
test('seal binds title, identifier, final text, declaration copies, and event order/count', async () => {
  for (const change of [
    (p) => (p.title += '乙'),
    (p) => (p.id += '1'),
    (p) => (p.text += '乙'),
    (p) => (p.declarations[0].tool += '乙'),
    (p) => p.log.reverse(),
    (p) => p.log.pop(),
    (p) => (p.synthetic = false),
  ]) {
    const p = structuredClone(small);
    change(p);
    assert.equal((await verify(p)).ok, false);
  }
  const p = structuredClone(samples[0]);
  p.log.find((e) => e.type === 'edit').pos = -1;
  assert.equal((await verify(await pack(p))).replayOK, false);
  await assert.rejects(verify({}));
});
test('one-pass classroom script: all five final paragraphs and eight separators were typed in one sitting', () => {
  const p = samples.find((p) => p.id === 'onepass'),
    s = summarize(p.log);
  assert.deepEqual(
    [s.typed, s.sessions, s.days, s.external, s.revisions, s.ai, s.paragraphs.length],
    [664, 1, 1, 0, 0, 0, 5],
  );
  assert.equal(replay(p.log), p.text);
});
test('paste totals count all pasted code points, even if removed later; marks survive adjacent edits', () => {
  const log = [
    { type: 'edit', source: 'type', pos: 0, added: '我', removed: '' },
    { type: 'edit', source: 'paste', pos: 1, added: '甲𠮷\n', removed: '' },
    { type: 'edit', source: 'cut', pos: 1, added: '', removed: '甲' },
    { type: 'edit', source: 'paste', pos: 1, added: '乙', removed: '𠮷' },
    { type: 'edit', source: 'undo', pos: 1, added: '𠮷', removed: '乙' },
  ].map((e, i) => ({ ...e, at: i }));
  const s = summarize(log);
  assert.deepEqual([s.typed, s.pasted, s.revisions, s.pastes[0].text], [1, 4, 3, '甲𠮷\n']);
  assert.deepEqual(replayRuns(log, 4), [
    { pasted: false, kind: 'typed', text: '我' },
    { pasted: true, kind: 'external', text: '乙\n' },
  ]);
  assert.deepEqual(replayRuns(log, 5), [
    { pasted: false, kind: 'typed', text: '我' },
    { pasted: true, kind: 'external', text: '𠮷\n' },
  ]);
});
test('active time excludes blur and session gaps and caps idle intervals', () => {
  const log = [
    ['start', 0],
    ['focus', 5000],
    ['blur', 95000],
    ['focus', 300000],
    ['end', 309000],
    ['start', 900000],
    ['end', 901000],
  ].map(([type, at]) => ({ type, at }));
  assert.equal(summarize(log).active, 75000);
});

test('class meets length, event scale, language, task and scenario constraints', async () => {
  assert.equal(samples.length, 12);
  const english = samples.filter((p) => !/[\u3400-\u9fff]/.test(p.text));
  assert.equal(english.length, 2);
  for (const p of samples) {
    assert.deepEqual(p.task, samples[0].task);
    assert(p.synthetic && p.scenario && p.log.length >= 200 && p.log.length < 4000);
    const count = english.includes(p)
      ? p.text.trim().split(/\s+/).length
      : p.text.match(/\p{Script=Han}/gu).length;
    assert(english.includes(p) ? count >= 250 && count <= 400 : count >= 600 && count <= 1200);
  }
  const stats = Object.fromEntries(samples.map((p) => [p.id, summarize(p.log)]));
  assert(stats.revision.sessions >= 3 && stats.revision.revisions >= 10);
  assert.equal(stats.night.sessions, 1);
  assert.equal(stats.onepass.revisions, 0);
  assert.equal(stats.paste.external, 1);
  assert(stats.notes.totals.external > stats.notes.typed);
  assert(stats.restore.moved && stats.restore.restored);
  assert(stats.outline.paragraphs.every((p) => p.rewrites > 0));
  assert(stats.aidraft.typed > stats.aidraft.totals.external && stats.aidraft.revisions >= 5);
  assert.deepEqual(
    new Set(samples.flatMap((p) => p.declarations.map((e) => e.purpose))),
    new Set(purposes.slice(0, 4)),
  );
});

test('copy, multiple clipboard entries, cut, deletion streaks, repeated pastes and replacements use earlier evidence only', () => {
  const log = [
    edit(0, '', '甲乙丙丁'),
    { type: 'copy', text: '甲', pos: 0, at: 0 },
    edit(3, '丁', '', 'cut'),
    edit(0, '', '丁', 'paste'),
    edit(1, '', '甲', 'paste'),
    edit(0, '', '外', 'paste'),
    edit(5, '丙', '', 'delete'),
    edit(4, '乙', '', 'delete'),
    edit(2, '', '乙丙', 'paste'),
    edit(0, '外', '外', 'paste'),
    edit(0, '', '外', 'paste'),
    edit(0, '', '丁', 'paste'),
  ];
  assert.deepEqual(pasteKinds(log).filter(Boolean), [
    'moved',
    'moved',
    'external',
    'restored',
    'external',
    'restored',
    'moved',
  ]);
  const s = summarize(log);
  assert.deepEqual([s.moved, s.restored, s.external, s.totals.restored], [3, 2, 2, 3]);
  assert(s.largest.every((p) => p.kind === 'external'));
  const player = replayPlayer(log);
  assert.deepEqual(
    new Set(player(log.length).map((r) => r.kind)),
    new Set(['typed', 'external', 'moved', 'restored']),
  );
  assert.equal(
    player(3)
      .map((r) => r.text)
      .join(''),
    replay(log, 3),
  );
  assert.equal(
    player(8)
      .map((r) => r.text)
      .join(''),
    replay(log, 8),
  );
});

test('session threshold, focus, empty opens, and uninterrupted delete/retype', () => {
  const log = [
    { type: 'start', at: 0 },
    { type: 'blur', at: 0 },
    { type: 'end', at: 1 },
    { type: 'start', at: 2 },
    { type: 'focus', at: 3 },
    edit(0, '', '1234567', 'type', 4),
    edit(0, '1234567', '', 'delete', 14),
    edit(0, '', '新', 'type', 30),
  ];
  assert.equal(summarize(log.slice(0, 5)).sessions, 0);
  assert.deepEqual(summarize(log).starts, [5]);
  log.push(
    edit(1, '', '短', 'type', 30 + sessionGap - 1),
    edit(2, '', '長', 'type', 30 + 2 * sessionGap - 1),
  );
  assert.deepEqual(summarize(log).starts, [5, 9]);
  log.push(
    { type: 'blur', at: 4000000 },
    { type: 'focus', at: 4000001 },
    edit(3, '', '回', 'type', 4000002),
  );
  assert.equal(summarize(log).sessions, 3);
});

test('axes collapse long gaps, preserve boundary indices, and include idle intervals on wall time', () => {
  const s = summarize([
    edit(0, '', '甲', 'type', 0),
    edit(1, '', '乙', 'type', 1000),
    edit(2, '', '丙', 'type', 86400000),
    edit(3, '', '丁', 'type', 86401000),
  ]);
  assert.deepEqual(axisPositions(s.points, 'writing'), [0, 0.5, 0.5, 1]);
  const wall = axisPositions(s.points, 'wall');
  assert(wall[1] < 0.001 && wall[2] > 0.999);
  assert.deepEqual(s.starts, [0, 2]);
  assert.equal(s.days, 2);
});

test('hand-checked narrative, paragraphs, evidence-grounded questions, and empty history', () => {
  const s = summarize(small.log),
    d = describe(s);
  assert.equal(
    d.prose,
    '分 1 個時段、跨 1 天編輯，有效寫作約 5 秒。歷次鍵入 2 字元，外部貼上 1 次，共 1 字元。以這兩項新增量計，外部貼上約佔 33%。最大一段外部貼上有 1 字元，之後在該範圍記錄到 0 次編輯。定稿第 1 段有 1 次刪改。學生聲明使用 AI 1 次（翻譯）。',
  );
  assert.equal(d.questions.length, 3);
  const empty = describe(summarize([]));
  assert(empty.prose.startsWith('尚無內文編輯紀錄'));
  assert.equal(empty.questions.length, 2);
  const multiline = [
    edit(0, '', '甲\n乙'),
    edit(2, '乙', '草'),
    edit(2, '草', '', 'delete'),
    edit(2, '', '稿'),
  ];
  assert.deepEqual(summarize(multiline).paragraphs, [
    { text: '甲', rewrites: 0 },
    { text: '稿', rewrites: 2 },
  ]);
});

test('task round trip, metadata seal, legacy draft and rule matching', async () => {
  const task = samples[0].task;
  assert.deepEqual(readTask(JSON.parse(JSON.stringify(task))), task);
  const p = await pack({ ...small, task });
  assert.deepEqual(p.task, task);
  assert((await verify(p)).ok && (await verify(small)).ok);
  p.task.note += '改';
  assert.equal((await verify(p)).hashOK, false);
  for (const bad of [{ due: '2026-02-30' }, { title: ' ' }, { rules: {} }])
    assert.throws(() => readTask({ ...task, ...bad }));
  assert.deepEqual(
    ['找資料', '翻譯', '產生草稿', '未知'].map((u) => ruleMatch(task, u)),
    ['符合規範', '規範要求聲明且已聲明', '規範不允許', '未提供對應規範'],
  );
});

test('report includes complete external paste list, declarations, integrity, metrics, chart and limits', () => {
  const log = [
    ...small.log,
    edit(2, '', '<筆記>', 'paste', 6000),
    { type: 'copy', pos: 1, text: '雨', at: 6100 },
    edit(2, '', '雨', 'paste', 6200),
  ];
  const record = {
    pkg: { ...small, log, task: samples[0].task },
    stats: summarize(log),
    check: { hashOK: false, replayOK: false, ok: false },
  };
  const html = report(record, '限制原文', 'writing');
  for (const item of [
    '合成示範資料',
    '完整性異常',
    '歷程描述',
    '鍵入字元',
    '時間軸',
    '<svg',
    '外部貼上明細',
    '&lt;筆記&gt;',
    '詞典',
    '規範要求聲明且已聲明',
    '限制原文',
  ])
    assert(html.includes(item), item);
  assert.equal((html.match(/class="paste-text"/g) || []).length, 2);
});

test('3,000-event incremental player seeks both directions without losing text or marks', () => {
  const log = Array.from({ length: 3000 }, (_, i) =>
    edit(i, '', i % 31 === 0 ? '雨' : '字', i % 31 === 0 ? 'paste' : 'type', i * 90),
  );
  const seek = replayPlayer(log);
  for (const n of [20, 3000, 2950, 120, 2800, 0, 3000]) {
    const runs = seek(n);
    assert.equal(runs.map((r) => r.text).join(''), replay(log, n));
    assert.equal(
      runs
        .filter((r) => r.kind === 'external')
        .map((r) => r.text)
        .join(''),
      '雨'.repeat(Math.ceil(n / 31)),
    );
  }
});

test('moving a revised paragraph keeps its history and leaves the adjoining paragraph intact', () => {
  const log = [
    edit(0, '', '甲\n乙\n丙'),
    edit(2, '乙', '稿'),
    edit(2, '稿\n', '', 'cut'),
    edit(0, '', '稿\n', 'paste'),
  ];
  assert.deepEqual(summarize(log).paragraphs, [
    { text: '稿', rewrites: 1 },
    { text: '甲', rewrites: 0 },
    { text: '丙', rewrites: 0 },
  ]);
  const removed = log.concat(edit(0, '稿\n', '', 'delete'));
  assert.deepEqual(summarize(removed).paragraphs, [
    { text: '甲', rewrites: 0 },
    { text: '丙', rewrites: 0 },
  ]);
});

test('ordinary paste accounting, session boundaries and discussion text on a second hand-traced sample', () => {
  const nextDay = 86400000;
  const log = [
    edit(0, '', '甲乙', 'type', 0),
    edit(1, '乙', '乙丁', 'paste', 1000),
    edit(2, '丁', '丙', 'type', 2000),
    { type: 'blur', at: 3000 },
    edit(3, '', '。', 'type', nextDay),
  ];
  const s = summarize(log);
  assert.deepEqual(s.starts, [0, 4]);
  assert.deepEqual(s.ends, [2, 4]);
  assert.equal(
    describe(s).prose,
    '分 2 個時段、跨 2 天編輯，有效寫作約 3 秒。歷次鍵入 4 字元，外部貼上 1 次，共 2 字元。以這兩項新增量計，外部貼上約佔 33%。最大一段外部貼上有 2 字元，之後在該範圍記錄到 1 次編輯。定稿第 1 段有 2 次刪改。紀錄中沒有 AI 使用聲明。',
  );
});

// ── 換裝置接著寫 ─────────────────────────────────────────────
import { resumeDraft, resumePlan } from '../app/core.js';

async function exportedPackage() {
  const log = [
    { type: 'start', at: 1000 },
    { type: 'edit', source: 'type', pos: 0, removed: '', added: '雨後', at: 2000 },
    { type: 'end', at: 3000 },
  ];
  return pack({ id: 'd1', title: '河堤', text: '雨後', log });
}

test('resumeDraft continues an exported package and marks the device change', async () => {
  const pkg = await exportedPackage();
  const draft = await resumeDraft(pkg, 5000);
  assert.equal(draft.id, 'd1');
  assert.equal(draft.title, '河堤');
  assert.equal(draft.text, '雨後');
  assert.deepEqual(draft.log.slice(0, 3), pkg.log);
  assert.deepEqual(draft.log[3], {
    type: 'resume',
    at: 5000,
    events: 3,
    seal: pkg.integrity.seal,
  });
  draft.log.push({ type: 'edit', source: 'type', pos: 2, removed: '', added: '散步', at: 6000 });
  draft.text = '雨後散步';
  const next = await pack(draft);
  assert.equal((await verify(next)).ok, true);
  assert.deepEqual(next.integrity.blocks.slice(0, 3), pkg.integrity.blocks);
});

test('resumeDraft never moves time backwards', async () => {
  const pkg = await exportedPackage();
  assert.equal((await resumeDraft(pkg, 10)).log.at(-1).at, 3000);
});

test('resumeDraft refuses a modified package', async () => {
  const pkg = await exportedPackage();
  pkg.text = '雨前';
  await assert.rejects(resumeDraft(pkg, 5000), /完整性/);
});

test('resumeDraft refuses synthetic demo packages', async () => {
  const pkg = await pack({ id: 'demo', title: '示範', text: '', log: [], synthetic: true });
  await assert.rejects(resumeDraft(pkg, 5000), /示範/);
});

test('verify rejects a resume event without a seal', async () => {
  const pkg = await exportedPackage();
  const draft = await resumeDraft(pkg, 5000);
  delete draft.log[3].seal;
  await assert.rejects(verify(await pack(draft)), /格式/);
});

test('resumePlan compares the local draft with the file', () => {
  const a = { type: 'start', at: 1 },
    b = { type: 'end', at: 2 },
    c = { type: 'start', at: 3 };
  assert.equal(resumePlan([a], [a, b]), 'replace');
  assert.equal(resumePlan([a, b], [a, b]), 'open');
  assert.equal(resumePlan([a, b, c], [a, b]), 'open');
  assert.equal(resumePlan([a, c], [a, b]), 'copy');
});

test('summary counts device changes and says so in plain words', async () => {
  const draft = await resumeDraft(await exportedPackage(), 5000);
  const s = summarize(draft.log);
  assert.equal(s.resumes, 1);
  assert.match(describe(s).prose, /換裝置接著寫 1 次/);
});
