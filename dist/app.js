import { change, chars, declarations, pack, resumeDraft, resumePlan } from './core.js';
import { $, esc, icon, notice, date } from './ui.js';
import { openStore, readDrafts, saveDraft, setting, setSetting } from './store.js';
import { bindReview, showReview, leaveReview, demo, preview } from './review.js';
import { purposes, policies, readTask } from './task.js';
import { drawNotebook } from './art.js';

let docs = new Map(),
  draft,
  writing = false,
  session = false,
  focused = false,
  composing = false,
  range = null,
  source = null,
  imeRange = null,
  persistAsked = false;
let route = '',
  version = 0,
  ready = false;
const dirty = new Map(),
  latestWrite = new Map();
const selected = () => [$('essay').selectionStart, $('essay').selectionEnd];
const titleOf = (d) => d.title || '未命名文章';
function persist(start) {
  const d = draft,
    seq = ++version;
  d.updated = Date.now();
  const from = Math.min(dirty.get(d.id) ?? start, start);
  $('save').textContent = '儲存中';
  // Retain the earliest unconfirmed offset until the newest transaction commits.
  dirty.set(d.id, from);
  const transaction = saveDraft(d, from);
  latestWrite.set(d.id, seq);
  transaction
    .then(() => {
      if (seq === latestWrite.get(d.id)) dirty.delete(d.id);
      if (seq === version) $('save').textContent = '已儲存在本機';
    })
    .catch(() => {
      $('save').textContent = '儲存失敗，請匯出備份';
      notice('本機儲存失敗，請先匯出目前的歷程檔。');
    });
}
function append(type, extra = {}) {
  if (!writing || !draft) return;
  const start = draft.log.length;
  draft.log.push({ type, at: Math.max(Date.now(), draft.log.at(-1)?.at ?? 0), ...extra });
  persist(start);
}
// 請瀏覽器把草稿當成持久資料保存；不保證時，提醒學生匯出備份。
function keepDrafts() {
  if (persistAsked) return;
  persistAsked = true;
  const ask = navigator.storage?.persist?.bind(navigator.storage);
  (ask ? ask() : Promise.resolve(false))
    .catch(() => false)
    .then((kept) => ($('backup-hint').hidden = kept));
}
function startSession() {
  if (!draft || !writing || session || route !== 'student' || document.hidden) return;
  keepDrafts();
  session = true;
  append('start');
  focused = document.activeElement === $('essay') && document.hasFocus();
  append(focused ? 'focus' : 'blur');
}
function setFocus(on) {
  if (!session || focused === on) return;
  focused = on;
  append(on ? 'focus' : 'blur');
}
function endSession() {
  if (!session) return;
  setFocus(false);
  append('end');
  session = false;
}
function newDraft() {
  return { id: crypto.randomUUID(), title: '', text: '', log: [], updated: Date.now() };
}
function draftList() {
  $('drafts').innerHTML = [...docs.values()]
    .sort((a, b) => b.updated - a.updated)
    .map(
      (d) =>
        '<button class="doc" data-id="' +
        esc(d.id) +
        '" aria-current="' +
        (d === draft) +
        '"><span>' +
        icon('doc') +
        '</span><span><b>' +
        esc(titleOf(d)) +
        '</b><small>' +
        chars(d.text) +
        ' 字元 · ' +
        date(d.updated) +
        '</small></span></button>',
    )
    .join('');
}
function counts() {
  const text = draft.text;
  const words =
    text.match(/[\p{Script=Latin}\p{N}]+(?:['’-][\p{Script=Latin}\p{N}]+)*/gu)?.length || 0;
  $('count').textContent = chars(text) + ' 字元　·　' + words + ' 個英文單字';
}
function aiList() {
  const items = declarations(draft.log);
  $('ai-count').textContent = items.length + ' 筆';
  $('student-ai').innerHTML = items
    .map(
      (e) =>
        '<div class="entry"><b>' +
        esc(e.tool) +
        '</b> · ' +
        esc(e.purpose) +
        '<p>' +
        esc(e.note) +
        '</p></div>',
    )
    .join('');
}
function choose(d) {
  endSession();
  composing = false;
  range = source = imeRange = null;
  draft = d;
  $('title').value = d.title;
  $('essay').value = d.text;
  counts();
  showTask(d.task);
  aiList();
  draftList();
  if (writing) setSetting('selected', d.id);
  startSession();
}
function applyEdit(kind, anchor) {
  const after = $('essay').value;
  if (draft.text === after && kind !== 'paste') return;
  const diff = change(draft.text, after, anchor);
  if (!diff.removed && !diff.added) return;
  draft.text = after;
  append('edit', { source: kind, ...diff });
  counts();
  draftList();
}
const sources = {
  insertFromPaste: 'paste',
  insertFromPasteAsQuotation: 'paste',
  deleteByCut: 'cut',
  historyUndo: 'undo',
  historyRedo: 'redo',
  insertFromComposition: 'ime',
  insertCompositionText: 'ime',
  insertText: 'type',
  insertLineBreak: 'type',
  insertParagraph: 'type',
};
function bindEditor() {
  const body = $('essay');
  body.addEventListener('compositionstart', () => {
    if (writing) {
      composing = true;
      imeRange = selected();
    }
  });
  body.addEventListener('compositionend', () => {
    if (!writing) return;
    composing = false;
    applyEdit('ime', imeRange);
    imeRange = range = source = null;
  });
  for (const [ev, kind] of [
    ['paste', 'paste'],
    ['cut', 'cut'],
  ])
    body.addEventListener(ev, () => {
      source = kind;
      range = selected();
    });
  body.addEventListener('copy', () => {
    const [pos, end] = selected();
    if (writing && !composing && end > pos)
      append('copy', { pos, text: draft.text.slice(pos, end) });
  });
  body.onbeforeinput = (e) => {
    if (composing || e.isComposing) return;
    range = selected();
    source =
      sources[e.inputType] || (e.inputType.startsWith('delete') ? 'delete' : source || 'other');
  };
  body.oninput = (e) => {
    if (!writing || composing || e.isComposing) return;
    const kind =
      source || sources[e.inputType] || (e.inputType?.startsWith('delete') ? 'delete' : 'other');
    let anchor = range;
    // After a collapsed deletion the caret disambiguates identical adjacent characters.
    if (kind === 'delete' && range && range[0] === range[1]) {
      const removed = draft.text.length - body.value.length;
      if (removed > 0) anchor = [body.selectionStart, body.selectionStart + removed];
    }
    applyEdit(kind, anchor);
    range = source = null;
  };
  body.onfocus = () => {
    startSession();
    setFocus(true);
  };
  body.onblur = () => setFocus(false);
  window.addEventListener('blur', () => setFocus(false));
  window.addEventListener('focus', () => {
    if (document.activeElement === body) setFocus(true);
  });
  $('title').oninput = () => {
    if (writing) {
      startSession();
      draft.title = $('title').value;
      persist(draft.log.length);
      draftList();
    }
  };
  $('new').onclick = () => {
    if (!writing) return;
    const d = newDraft();
    docs.set(d.id, d);
    choose(d);
    $('title').focus();
  };
  $('drafts').onclick = (e) => {
    const id = e.target.closest('[data-id]')?.dataset.id;
    if (docs.has(id) && docs.get(id) !== draft) choose(docs.get(id));
  };
  const updateRule = () => {
    const purpose = $('ai-form').elements.purpose.value;
    $('purpose-rule').textContent = draft.task
      ? purpose + '的作業規範為「' + draft.task.rules[purpose] + '」。'
      : '此草稿未附作業規範。';
  };
  $('ai-form').elements.purpose.onchange = updateRule;
  $('declare').onclick = () => {
    updateRule();
    $('ai-dialog').showModal();
  };
  $('cancel').onclick = () => $('ai-dialog').close();
  $('ai-form').onsubmit = (e) => {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.target));
    if (!fields.tool.trim()) {
      notice('請填寫工具名稱。');
      return;
    }
    startSession();
    append('declaration', fields);
    aiList();
    e.target.reset();
    $('ai-dialog').close();
    notice('已加入使用聲明');
  };
  $('export').onclick = async () => {
    endSession();
    const copy = await pack(draft);
    download(copy.title, '.xiezhi.json', JSON.stringify(copy, null, 2), 'application/json');
  };
  $('plain').onclick = () => download(draft.title, '.txt', draft.text, 'text/plain;charset=utf-8');
  $('preview').onclick = async () => {
    go('teacher');
    await preview(await pack(draft));
  };
}
function showTask(task) {
  $('task-rules').innerHTML = task
    ? '<h3>' +
      esc(task.title) +
      '</h3><p>截止日　' +
      esc(task.due) +
      '</p><dl class="rule-list">' +
      purposes
        .map((p) => '<div><dt>' + p + '</dt><dd>' + esc(task.rules[p]) + '</dd></div>')
        .join('') +
      '</dl><p>' +
      esc(task.note) +
      '</p>'
    : '<p>收到老師的作業檔後，可在這裡開啟並查看 AI 使用規範。</p>';
}
function bindTasks() {
  $('policy-fields').insertAdjacentHTML(
    'beforeend',
    purposes
      .map(
        (p) =>
          '<label>' +
          p +
          '<select name="' +
          p +
          '">' +
          policies.map((v) => '<option>' + v + '</option>').join('') +
          '</select></label>',
      )
      .join(''),
  );
  $('create-task').onclick = () => $('task-dialog').showModal();
  $('close-task').onclick = () => $('task-dialog').close();
  $('task-form').onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const task = readTask({
        format: 'xiezhi-task/1',
        id: crypto.randomUUID(),
        title: f.get('title').trim(),
        due: f.get('due'),
        note: f.get('note'),
        rules: Object.fromEntries(purposes.map((p) => [p, f.get(p)])),
      });
      download(task.title, '.xiezhi-task.json', JSON.stringify(task, null, 2), 'application/json');
      $('task-dialog').close();
    } catch (error) {
      notice(error.message);
    }
  };
  $('resume').onclick = () => $('resume-file').click();
  $('resume-file').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!writing || !file) return;
    let pkg;
    try {
      pkg = JSON.parse(await file.text());
    } catch {
      notice('無法讀取這個檔案，請選寫跡匯出的歷程檔（.xiezhi.json）。');
      return;
    }
    const local = docs.get(pkg?.id);
    const plan = local && Array.isArray(pkg.log) ? resumePlan(local.log, pkg.log) : 'replace';
    if (plan === 'open') {
      choose(local);
      notice('這台裝置上已有這份草稿的最新版本，已直接開啟。');
      return;
    }
    try {
      const d = await resumeDraft(pkg);
      if (plan === 'copy') {
        d.id = crypto.randomUUID();
        d.title = titleOf(d) + '（匯入）';
      }
      docs.set(d.id, d);
      choose(d);
      persist(0);
      notice(plan === 'copy' ? '這台裝置上的同一份草稿內容不同，已另存一份，兩邊都保留。' : '已從歷程檔接著寫。');
    } catch (error) {
      notice(/完整性|示範/.test(error.message) ? error.message : '無法讀取這個歷程檔，請確認是寫跡匯出的檔案。');
    }
  };
  $('open-task').onclick = () => $('task-file').click();
  $('task-file').onchange = async (e) => {
    if (!writing || !e.target.files[0]) return;
    try {
      const task = readTask(JSON.parse(await e.target.files[0].text()));
      const d = { ...newDraft(), task };
      docs.set(d.id, d);
      choose(d);
      persist(0);
      $('title').focus();
    } catch {
      notice('無法讀取作業規範檔，請確認檔案內容。');
    }
    e.target.value = '';
  };
}
function download(title, ext, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = (title || '未命名文章').replace(/[/\\:*?"<>|]/g, '_') + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
function go(to) {
  if (location.hash !== '#' + to) location.hash = to;
  display(to);
}
function display(to) {
  if (!['teacher', 'help', 'student'].includes(to)) to = 'student';
  if (to === route) return;
  if (route === 'student') endSession();
  if (route === 'teacher') leaveReview();
  route = to;
  for (const id of ['student', 'teacher', 'help']) $(id).hidden = id !== to;
  document.querySelectorAll('nav a').forEach((a) => {
    if (a.hash === '#' + to) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (to === 'student') startSession();
  if (to === 'teacher') showReview();
  window.scrollTo(0, 0);
}
function theme(name) {
  document.documentElement.dataset.theme = name;
  $('theme').innerHTML = icon(name === 'dark' ? 'sun' : 'moon');
  $('theme').setAttribute('aria-label', name === 'dark' ? '切換淺色模式' : '切換深色模式');
  if (route === 'teacher') showReview();
}
function allowEditing(value) {
  for (const id of ['title', 'essay', 'declare', 'new', 'open-task']) $(id).disabled = !value;
  if (!value) $('save').textContent = '等待編輯權限';
}
async function loadDrafts() {
  docs = await readDrafts();
  let d = docs.get(await setting('selected')) || docs.values().next().value;
  if (!d) {
    d = newDraft();
    docs.set(d.id, d);
  }
  if (writing) {
    for (const doc of docs.values()) {
      const last = doc.log.at(-1);
      if (last && last.type !== 'end') {
        doc.log.push({ type: 'end', at: last.at });
        await saveDraft(doc, doc.log.length - 1);
      }
    }
  }
  choose(d);
}
async function init() {
  document.querySelectorAll('[data-icon]').forEach((el) => (el.outerHTML = icon(el.dataset.icon)));
  drawNotebook($('notebook'));
  bindTasks();
  bindEditor();
  bindReview();
  window.addEventListener('hashchange', () => display(location.hash.slice(1)));
  display(location.hash.slice(1));
  allowEditing(false);
  await openStore();
  theme(
    (await setting('theme')) ||
      (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
  );
  $('theme').onclick = () => {
    const name = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    theme(name);
    setSetting('theme', name);
  };
  document.querySelectorAll('[data-demo]').forEach(
    (b) =>
      (b.onclick = async () => {
        go('teacher');
        await demo();
      }),
  );
  // A second tab can review/export and automatically gains editing access when the writer closes.
  await loadDrafts();
  if (navigator.locks) {
    navigator.locks
      .request('xiezhi-draft-writer', async () => {
        writing = true;
        await loadDrafts();
        allowEditing(true);
        ready = true;
        await new Promise((resolve) =>
          window.addEventListener('pagehide', resolve, { once: true }),
        );
      })
      .catch(() => notice('無法取得本機草稿的編輯權限。'));
    $('save').textContent = '其他分頁編輯時僅能預覽';
  } else {
    writing = true;
    await loadDrafts();
    allowEditing(true);
    ready = true;
  }
}
window.addEventListener('pagehide', endSession);
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) endSession();
  else if (ready) startSession();
});
init().catch(() => notice('無法開啟本機草稿，請確認瀏覽器允許儲存網站資料。'));
if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistration('./')
    .then((existing) =>
      existing?.scope === new URL('./', location.href).href
        ? existing
        : navigator.serviceWorker.register('./sw.js', { updateViaCache: 'all' }),
    )
    .then(() => navigator.serviceWorker.ready)
    .then(() => {
      $('offline').textContent = '已可離線使用';
    })
    .catch(() => {
      $('offline').textContent = '離線資源未就緒';
    });
} else {
  $('offline').textContent = '此環境無法離線使用';
}
