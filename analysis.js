export const pasteLabels = {
  moved: '文內搬移',
  restored: '重貼先前刪除的內容',
  external: '外部貼上',
};
export const sessionGap = 30 * 60 * 1000;
const size = (text) => Array.from(text).length;

// Match only earlier evidence. A clipboard match takes precedence over an ordinary deletion.
export function pasteKinds(log) {
  const clipboard = new Set(),
    deleted = new Set(),
    result = [];
  let streak = null;
  for (const [i, e] of log.entries()) {
    if (e.type === 'copy') clipboard.add(e.text);
    if (e.type !== 'edit') continue;
    if (e.source === 'paste' && e.added) {
      result[i] = clipboard.has(e.added) ? 'moved' : deleted.has(e.added) ? 'restored' : 'external';
    }
    if (e.source === 'cut' && e.removed) clipboard.add(e.removed);
    if (e.removed) deleted.add(e.removed);
    if (e.source === 'delete' && !e.added && e.removed) {
      let removed = e.removed;
      if (streak?.pos === e.pos) removed = streak.text + removed;
      else if (streak?.pos === e.pos + removed.length) removed += streak.text;
      streak = { pos: e.pos, text: removed };
      deleted.add(removed);
    } else streak = null;
  }
  return result;
}

function times(log) {
  let active = 0,
    previous,
    focus = false,
    inSession = false;
  const starts = [],
    ends = [],
    clock = [];
  for (const [i, e] of log.entries()) {
    const gap = previous === undefined ? 0 : Math.max(0, e.at - previous);
    if (gap >= sessionGap) inSession = false;
    else if (focus) active += Math.min(gap, 60000);
    if (e.type === 'edit') {
      if (!inSession) starts.push(i);
      ends[starts.length - 1] = i;
      inSession = focus = true;
    }
    if (e.type === 'end' || e.type === 'blur') inSession = focus = false;
    if (e.type === 'start' || e.type === 'focus') focus = true;
    clock.push(active);
    previous = e.at;
  }
  return { starts, ends, clock, active };
}

// Keep sets of edit indices on lines. Splits inherit history, merges take the union,
// and whole lines pasted from a prior cut carry their history to the new position.
function paragraphHistory(log) {
  let text = '',
    lines = [new Set()];
  const clippings = new Map();
  for (const [index, e] of log.entries()) {
    if (e.type !== 'edit') continue;
    const prefix = text.slice(0, e.pos),
      suffix = text.slice(e.pos + e.removed.length);
    const first = prefix.split('\n').length - 1,
      count = e.removed.split('\n').length;
    const old = lines.slice(first, first + count);
    const left = prefix.split('\n').at(-1),
      right = suffix.split('\n')[0];
    const incoming = e.added.split('\n');
    const carried = e.source === 'paste' ? clippings.get(e.added) : null;
    const removedLines = e.removed.split('\n');
    if (e.source === 'cut')
      clippings.set(
        e.removed,
        removedLines.map((part, i) => (part ? old[i] : null)),
      );
    const deletesWholeLines =
      !e.added &&
      count > 1 &&
      ((!left && e.removed.endsWith('\n')) || (!right && e.removed.startsWith('\n')));
    const revised = e.removed && !deletesWholeLines && !['cut', 'undo', 'redo'].includes(e.source);
    const replacement = incoming.map((part, n) => {
      const ids = new Set(carried?.[n]);
      function inherit(history) {
        for (const id of history || []) ids.add(id);
      }
      if (n === 0 && left) inherit(old[0]);
      if (n === incoming.length - 1 && right) inherit(old.at(-1));
      // An emptied paragraph can be filled by later keystrokes before the next newline.
      if (count === 1 && incoming.length === 1 && e.source !== 'cut') inherit(old[0]);
      if (revised) {
        for (const history of old) inherit(history);
        ids.add(index);
      }
      return ids;
    });
    lines.splice(first, count, ...replacement);
    text = prefix + e.added + suffix;
  }
  return text
    .split('\n')
    .map((text, i) => ({ text, rewrites: lines[i]?.size || 0 }))
    .filter((p) => p.text.trim());
}

export function summarize(log) {
  const kinds = pasteKinds(log),
    { starts, ends, clock, active } = times(log);
  const counts = { moved: 0, restored: 0, external: 0 };
  const totals = { ...counts },
    points = [],
    pastes = [],
    aiUses = [];
  let resumes = 0,
    typed = 0,
    revisions = 0,
    length = 0;
  // Intervals track edits to pasted spans while they remain at this location.
  let spans = [];
  for (const [i, e] of log.entries()) {
    if (e.type === 'edit') {
      const removed = e.removed.length,
        added = e.added.length,
        end = e.pos + removed;
      for (const p of spans) {
        if (end <= p.start) {
          p.start += added - removed;
          p.end += added - removed;
        } else if (e.pos < p.end) {
          p.edits++;
          p.start = Math.min(p.start, e.pos);
          p.end = Math.max(e.pos + added, p.end + added - removed);
        }
      }
      spans = spans.filter((p) => p.end > p.start);
      const n = size(e.added);
      if (kinds[i]) {
        const kind = kinds[i];
        counts[kind]++;
        totals[kind] += n;
        const p = {
          kind,
          text: e.added,
          n,
          at: e.at,
          index: i,
          edits: 0,
          start: e.pos,
          end: e.pos + added,
        };
        pastes.push(p);
        spans.push(p);
      }
      if (e.source === 'ime' || e.source === 'type') typed += n;
      if (e.removed) revisions++;
      length += n - size(e.removed);
    }
    if (e.type === 'declaration') aiUses.push(e.purpose);
    if (e.type === 'resume') resumes++;
    points.push({
      at: e.at,
      writing: clock[i],
      length,
      type: kinds[i] || (e.type === 'edit' ? e.source : e.type),
    });
  }
  const edits = log.filter((e) => e.type === 'edit');
  const day = (at) => Math.floor((at + 8 * 3600000) / 86400000);
  return {
    ...counts,
    totals,
    typed,
    pasted: Object.values(totals).reduce((a, b) => a + b, 0),
    revisions,
    starts,
    ends,
    sessions: starts.length,
    active,
    kinds,
    pastes,
    points,
    aiUses,
    ai: aiUses.length,
    resumes,
    largest: pastes.filter((p) => p.kind === 'external').sort((a, b) => b.n - a.n),
    paragraphs: paragraphHistory(log),
    days: edits.length ? day(edits.at(-1).at) - day(edits[0].at) + 1 : 0,
  };
}

export function describe(s) {
  const amount =
    s.active < 60000 ? Math.floor(s.active / 1000) + ' 秒' : Math.round(s.active / 60000) + ' 分鐘';
  const sentences = [
    s.sessions
      ? '分 ' + s.sessions + ' 個時段、跨 ' + s.days + ' 天編輯，有效寫作約 ' + amount + '。'
      : '尚無內文編輯紀錄。',
  ];
  sentences.push(
    '歷次鍵入 ' +
      s.typed +
      ' 字元，外部貼上 ' +
      s.external +
      ' 次，共 ' +
      s.totals.external +
      ' 字元。',
  );
  if (s.external && s.typed) {
    const share = Math.round((100 * s.totals.external) / (s.typed + s.totals.external));
    sentences.push('以這兩項新增量計，外部貼上約佔 ' + share + '%。');
  }
  const p = s.largest[0];
  if (p)
    sentences.push(
      '最大一段外部貼上有 ' + p.n + ' 字元，之後在該範圍記錄到 ' + p.edits + ' 次編輯。',
    );
  if (s.moved || s.restored)
    sentences.push('另有 ' + s.moved + ' 次文內搬移、' + s.restored + ' 次重貼先前刪除的內容。');
  const most = s.paragraphs.reduce(
    (best, p, i, a) => (best < 0 || p.rewrites > a[best].rewrites ? i : best),
    -1,
  );
  if (most >= 0 && s.paragraphs[most].rewrites)
    sentences.push('定稿第 ' + (most + 1) + ' 段有 ' + s.paragraphs[most].rewrites + ' 次刪改。');
  if (s.resumes)
    sentences.push('曾用匯出的歷程檔換裝置接著寫 ' + s.resumes + ' 次。');
  sentences.push(
    s.ai
      ? '學生聲明使用 AI ' + s.ai + ' 次（' + s.aiUses.join('、') + '）。'
      : '紀錄中沒有 AI 使用聲明。',
  );
  const questions = [p ? '這段外部貼上的內容原本記在哪裡？' : '動筆前，你怎麼整理要寫的內容？'];
  questions.push(
    s.moved
      ? '調整段落位置時，你希望讀者先看到什麼？'
      : s.sessions > 1
        ? '再次打開草稿時，你先回看了哪一段？'
        : '你想挑哪一句說說當時的寫法？',
  );
  if (s.ai) questions.push('這次聲明的工具協助了哪個步驟？');
  return { prose: sentences.join(''), questions };
}
export function axisPositions(points, axis) {
  const values = points.map((p) => (axis === 'writing' ? p.writing : p.at));
  const start = values[0] || 0,
    span = Math.max(1, values.at(-1) - start);
  return values.map((v) => (v - start) / span);
}
