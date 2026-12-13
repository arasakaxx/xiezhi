import { pasteKinds } from './analysis.js';
import { readTask } from './task.js';
export { summarize } from './analysis.js';
// Positions refer to UTF-16 offsets, like textarea.selectionStart.
export const chars = (text) => Array.from(text).length;
export const declarations = (log) => log.filter((e) => e.type === 'declaration');
const kinds = ['type', 'ime', 'paste', 'cut', 'delete', 'undo', 'redo', 'other'];
const plain = (value) => value && typeof value === 'object' && !Array.isArray(value);

export function change(before, after, selection) {
  if (selection) {
    const [start, end] = selection;
    const insertedEnd = after.length - (before.length - end);
    if (
      start >= 0 &&
      end <= before.length &&
      start <= end &&
      insertedEnd >= start &&
      before.slice(0, start) === after.slice(0, start) &&
      before.slice(end) === after.slice(insertedEnd)
    ) {
      return {
        pos: start,
        removed: before.slice(start, end),
        added: after.slice(start, insertedEnd),
      };
    }
  }
  let left = 0,
    a = before.length,
    b = after.length;
  while (left < a && left < b && before[left] === after[left]) left++;
  while (a > left && b > left && before[a - 1] === after[b - 1]) {
    a--;
    b--;
  }
  // Keep a shared surrogate half with the character it belongs to.
  if (
    left > 0 &&
    /[\uD800-\uDBFF]/.test(before[left - 1]) &&
    /[\uDC00-\uDFFF]/.test(before[left] || after[left])
  )
    left--;
  if (a < before.length && /[\uDC00-\uDFFF]/.test(before[a])) {
    a++;
    b++;
  }
  return { pos: left, removed: before.slice(left, a), added: after.slice(left, b) };
}

function apply(text, event) {
  const { pos, removed, added } = event;
  if (
    !Number.isSafeInteger(pos) ||
    pos < 0 ||
    pos + removed.length > text.length ||
    text.slice(pos, pos + removed.length) !== removed
  )
    throw Error('編輯位置或刪除內容不符');
  return text.slice(0, pos) + added + text.slice(pos + removed.length);
}
export function replay(log, end = log.length) {
  let text = '';
  for (const e of log.slice(0, end)) {
    if (e.type === 'edit') text = apply(text, e);
    if (e.type === 'copy' && text.slice(e.pos, e.pos + e.text.length) !== e.text)
      throw Error('複製位置不符');
  }
  return text;
}
// The browser can undo a whole typing group in one event. Walk reversible
// patches to find that state and recover the provenance of restored text.
export function replayPlayer(log, kinds = pasteKinds(log)) {
  let text = '',
    marks = '',
    frame = 0,
    history = [],
    cursor = 0;
  const patches = [];
  let visibleText = '',
    visibleMarks = '',
    visibleFrame = 0;
  function replace(s, pos, removedLength, addition) {
    return s.slice(0, pos) + addition + s.slice(pos + removedLength);
  }
  function restore(next, forward) {
    let candidate = text,
      flags = marks,
      i = cursor;
    while (forward ? i < history.length : i > 0) {
      const patch = forward ? history[i++] : history[--i];
      const remove = forward ? patch.removed : patch.added;
      const add = forward ? patch.added : patch.removed;
      const restored = forward ? patch.newMarks : patch.oldMarks;
      candidate = replace(candidate, patch.pos, remove.length, add);
      flags = replace(flags, patch.pos, remove.length, restored);
      if (candidate === next) {
        cursor = i;
        marks = flags;
        return true;
      }
    }
    return false;
  }
  function edit(e) {
    const next = apply(text, e);
    const isHistory = e.source === 'undo' || e.source === 'redo';
    if (!isHistory || !restore(next, e.source === 'redo')) {
      const oldMarks = marks.slice(e.pos, e.pos + e.removed.length);
      const newMarks = ({ moved: '2', restored: '3', external: '1' }[kinds[frame]] || '0').repeat(
        e.added.length,
      );
      marks = replace(marks, e.pos, e.removed.length, newMarks);
      history.length = cursor;
      history.push({ pos: e.pos, added: e.added, removed: e.removed, oldMarks, newMarks });
      cursor++;
    }
    text = next;
  }
  return function seek(end) {
    while (frame < end) {
      const e = log[frame];
      if (e.type === 'edit') {
        const before = marks;
        edit(e);
        patches[frame] =
          e.source === 'undo' || e.source === 'redo'
            ? change(before, marks)
            : {
                pos: e.pos,
                removed: before.slice(e.pos, e.pos + e.removed.length),
                added: marks.slice(e.pos, e.pos + e.added.length),
              };
      }
      frame++;
    }
    if (end === frame) {
      visibleText = text;
      visibleMarks = marks;
      visibleFrame = end;
    }
    while (visibleFrame !== end) {
      const forward = visibleFrame < end;
      const index = forward ? visibleFrame++ : --visibleFrame;
      const e = log[index],
        patch = patches[index];
      if (!patch) continue;
      const remove = forward ? e.removed : e.added;
      visibleText = replace(visibleText, e.pos, remove.length, forward ? e.added : e.removed);
      visibleMarks = replace(
        visibleMarks,
        patch.pos,
        (forward ? patch.removed : patch.added).length,
        forward ? patch.added : patch.removed,
      );
    }
    const runs = [];
    for (const match of visibleMarks.matchAll(/0+|1+|2+|3+/g)) {
      runs.push({
        pasted: match[0][0] !== '0',
        kind: ['typed', 'external', 'moved', 'restored'][Number(match[0][0])],
        text: visibleText.slice(match.index, match.index + match[0].length),
      });
    }
    return runs;
  };
}
export const replayRuns = (log, end) => replayPlayer(log)(end);

function canonical(x) {
  if (Array.isArray(x)) return '[' + x.map(canonical).join(',') + ']';
  if (plain(x))
    return (
      '{' +
      Object.keys(x)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canonical(x[k]))
        .join(',') +
      '}'
    );
  return JSON.stringify(x);
}
const encoder = new TextEncoder();
async function hash(value) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(canonical(value)));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('');
}
async function chain(log) {
  let previous = '寫跡/1';
  const blocks = [];
  for (const event of log) {
    previous = await hash([previous, event]);
    blocks.push(previous);
  }
  return blocks;
}
function envelope(pkg, last) {
  const { log, integrity, ...metadata } = pkg;
  return [metadata, log.length, last ?? '寫跡/1'];
}
export async function pack(draft) {
  const { id, title, text, log, synthetic = false } = structuredClone(draft);
  const pkg = { version: 1, id, title, text, synthetic, log, declarations: declarations(log) };
  if (draft.task) pkg.task = readTask(draft.task);
  if (synthetic && draft.scenario) pkg.scenario = draft.scenario;
  const blocks = await chain(log);
  pkg.integrity = { blocks, seal: await hash(envelope(pkg, blocks.at(-1))) };
  return pkg;
}
function validEvent(e) {
  if (!plain(e) || !Number.isSafeInteger(e.at) || e.at < 0 || e.at > 8640000000000000) return false;
  if (e.type === 'edit')
    return (
      kinds.includes(e.source) &&
      typeof e.added === 'string' &&
      typeof e.removed === 'string' &&
      Number.isSafeInteger(e.pos)
    );
  if (e.type === 'copy')
    return typeof e.text === 'string' && Number.isSafeInteger(e.pos) && e.pos >= 0;
  if (e.type === 'declaration')
    return ['tool', 'purpose', 'note'].every((k) => typeof e[k] === 'string');
  if (e.type === 'resume')
    return typeof e.seal === 'string' && Number.isSafeInteger(e.events) && e.events >= 0;
  return ['start', 'end', 'focus', 'blur'].includes(e.type);
}
export async function verify(pkg) {
  if (
    !plain(pkg) ||
    pkg.version !== 1 ||
    !['id', 'text', 'title'].every((k) => typeof pkg[k] === 'string') ||
    typeof pkg.synthetic !== 'boolean' ||
    !Array.isArray(pkg.log) ||
    !pkg.log.every(validEvent)
  )
    throw Error('無法辨識此歷程檔的格式');
  if (pkg.task !== undefined) readTask(pkg.task);
  const blocks = await chain(pkg.log);
  const hashOK =
    canonical(blocks) === canonical(pkg.integrity?.blocks) &&
    (await hash(envelope(pkg, blocks.at(-1)))) === pkg.integrity?.seal &&
    canonical(declarations(pkg.log)) === canonical(pkg.declarations);
  let replayOK = false;
  try {
    replayOK = replay(pkg.log) === pkg.text;
  } catch {
    /* invalid editing position */
  }
  return { hashOK, replayOK, ok: hashOK && replayOK };
}

// 換裝置接著寫：從自己匯出的歷程檔還原草稿。舊紀錄原封不動，後面加一筆
// resume 事件，記下接續時的事件數和舊檔封印，老師看得到在哪裡換過裝置。
export async function resumeDraft(pkg, at = Date.now()) {
  if (!(await verify(pkg)).ok) throw Error('這個歷程檔沒有通過完整性檢查，不能接著寫');
  if (pkg.synthetic) throw Error('示範資料不能接著寫');
  const log = structuredClone(pkg.log);
  log.push({
    type: 'resume',
    at: Math.max(at, log.at(-1)?.at ?? 0),
    events: pkg.log.length,
    seal: pkg.integrity.seal,
  });
  const draft = { id: pkg.id, title: pkg.title, text: pkg.text, log, updated: at };
  if (pkg.task) draft.task = readTask(pkg.task);
  return draft;
}
// 這台裝置已經有同一份草稿時：檔案較新就取代，本機較新或相同就直接開，
// 兩邊各自寫過（分岔）就另存一份，不覆蓋任何紀錄。
export function resumePlan(localLog, fileLog) {
  const prefix = (a, b) => a.length <= b.length && canonical(a) === canonical(b.slice(0, a.length));
  if (prefix(fileLog, localLog)) return 'open';
  if (prefix(localLog, fileLog)) return 'replace';
  return 'copy';
}
