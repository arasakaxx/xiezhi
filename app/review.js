import { replayPlayer, summarize, verify } from './core.js';
import { $, esc, date, duration, notice } from './ui.js';
import { pasteLabels } from './analysis.js';
import {
  fields,
  metrics,
  badge,
  narrative,
  integrity,
  pasteList,
  declarationList,
  chart,
  report,
} from './presentation.js';
import { samples } from './samples.js';

let previewRecord = null;
let records = [],
  current = 0,
  mode = 'detail',
  timer,
  sortKey = 'title',
  direction = 1;
const label = (pkg) => pkg.title || '未命名文章';
const synthetic = '合成示範資料';
const get = (r, k) => (k === 'title' ? label(r.pkg) : k === 'ok' ? Number(r.check.ok) : r.stats[k]);
export function stopReplay() {
  clearInterval(timer);
  timer = null;
}
async function inspect(pkg) {
  return { pkg, check: await verify(pkg), stats: summarize(pkg.log) };
}
export async function demo() {
  const additions = await Promise.all(samples.map(inspect));
  // Keep user imports alongside the examples and ignore repeat clicks on the demo button.
  previewRecord = null;
  records = records.filter((r) => !r.bundled);
  current = records.length;
  records.push(...additions.map((r) => ({ ...r, bundled: true })));
  mode = 'detail';
  showReview();
}
export async function preview(pkg) {
  previewRecord = await inspect(pkg);
  mode = 'detail';
  showReview();
}
export function leaveReview() {
  previewRecord = null;
  stopReplay();
}
async function loadFiles(files) {
  const errors = [];
  let first = -1;
  for (const file of files) {
    try {
      const item = await inspect(JSON.parse(await file.text()));
      if (first < 0) first = records.length;
      records.push(item);
    } catch {
      errors.push(file.name);
    }
  }
  if (first >= 0) {
    previewRecord = null;
    current = first;
    mode = 'detail';
  }
  showReview();
  if (errors.length) notice('無法讀取歷程檔：' + errors.join('、'));
}
export function bindReview() {
  $('detail-tab').onclick = () => {
    mode = 'detail';
    showReview();
  };
  $('class-tab').onclick = () => {
    previewRecord = null;
    mode = 'class';
    showReview();
  };
  $('pick').onclick = () => $('files').click();
  $('files').onchange = async (e) => {
    await loadFiles(Array.from(e.target.files));
    e.target.value = '';
  };
  const teacher = $('teacher');
  teacher.ondragover = (e) => {
    e.preventDefault();
    teacher.classList.add('drag');
  };
  teacher.ondragleave = () => teacher.classList.remove('drag');
  teacher.ondrop = (e) => {
    e.preventDefault();
    teacher.classList.remove('drag');
    loadFiles(Array.from(e.dataTransfer.files));
  };
}
function table() {
  const rows = records
    .map((record, index) => ({ record, index }))
    .sort((a, b) => {
      const x = get(a.record, sortKey),
        y = get(b.record, sortKey);
      return direction * (typeof x === 'string' ? x.localeCompare(y, 'zh-TW') : x - y);
    });
  const groups = new Map();
  for (const row of rows) {
    const task = row.record.pkg.task,
      key = task?.id || '';
    if (!groups.has(key)) groups.set(key, { task, rows: [] });
    groups.get(key).rows.push(row);
  }
  const headers = fields
    .map(
      ([k, title]) =>
        '<th scope="col" aria-sort="' +
        (sortKey !== k ? 'none' : direction === 1 ? 'ascending' : 'descending') +
        '"><button data-sort="' +
        k +
        '">' +
        title +
        ' ' +
        (sortKey !== k ? '↕' : direction === 1 ? '↑' : '↓') +
        '</button></th>',
    )
    .join('');
  function rowHTML({ record: r, index }) {
    return (
      '<tr><td><button data-open="' +
      index +
      '">' +
      esc(label(r.pkg)) +
      '</button>' +
      (r.pkg.synthetic ? '<small>' + synthetic + '</small>' : '') +
      '</td>' +
      fields
        .slice(1)
        .map(
          ([k]) =>
            '<td>' +
            (k === 'ok'
              ? badge(r.check.ok)
              : k === 'active'
                ? duration(r.stats.active)
                : r.stats[k]) +
            '</td>',
        )
        .join('') +
      '</tr>'
    );
  }
  $('review').innerHTML = [...groups.values()]
    .map(
      ({ task, rows }) =>
        '<section class="panel class-group"><div class="panel-head"><h2>' +
        esc(task?.title || '未附作業規範') +
        '</h2><span class="quantity">' +
        rows.length +
        ' 篇歷程</span></div>' +
        '<div class="table-wrap" tabindex="0" aria-label="可左右捲動的全班總覽"><table><thead><tr>' +
        headers +
        '</tr></thead><tbody>' +
        rows.map(rowHTML).join('') +
        '</tbody></table></div></section>',
    )
    .join('');
  $('review')
    .querySelectorAll('[data-sort]')
    .forEach(
      (b) =>
        (b.onclick = () => {
          direction = b.dataset.sort === sortKey ? -direction : 1;
          sortKey = b.dataset.sort;
          table();
        }),
    );
  $('review')
    .querySelectorAll('[data-open]')
    .forEach(
      (b) =>
        (b.onclick = () => {
          current = Number(b.dataset.open);
          mode = 'detail';
          showReview();
        }),
    );
}
let axis = 'writing';
const eventNames = {
  start: '開啟寫作',
  end: '結束寫作',
  focus: '取得焦點',
  blur: '離開編輯器',
  declaration: '新增聲明',
  resume: '換裝置接著寫',
  copy: '複製',
  type: '輸入',
  ime: '中文選字完成',
  cut: '剪下',
  delete: '刪除',
  undo: '復原',
  redo: '重做',
  other: '編輯',
  paste: '貼上',
};

function bindPlayer(log, s, pkg) {
  const seek = replayPlayer(log, s.kinds),
    scrub = $('scrub');
  const targets = {
    paste: s.pastes.map((p) => p.index + 1),
    declaration: [],
    session: s.starts.map((i) => i + 1),
  };
  log.forEach((e, i) => {
    if (e.type === 'declaration') targets.declaration.push(i + 1);
  });
  function target(forward) {
    const indices = targets[$('jump-type').value],
      n = Number(scrub.value);
    return forward ? indices.find((i) => i > n) : indices.findLast((i) => i < n);
  }
  function buttons() {
    $('prev').disabled = target(false) === undefined;
    $('next').disabled = target(true) === undefined;
  }
  function frame() {
    const n = Number(scrub.value),
      e = log[n - 1];
    $('step').textContent =
      (pkg.synthetic ? synthetic + ' · ' : '') + n + ' / ' + log.length + ' 筆';
    $('event').textContent = e
      ? date(e.at, true) +
        ' · ' +
        (pasteLabels[s.kinds[n - 1]] || eventNames[e.type === 'edit' ? e.source : e.type])
      : '尚未開始寫作';
    try {
      $('output').innerHTML = seek(n)
        .map((r) =>
          r.pasted
            ? '<mark class="' +
              r.kind +
              '" title="' +
              pasteLabels[r.kind] +
              '">' +
              esc(r.text) +
              '</mark>'
            : esc(r.text),
        )
        .join('');
    } catch {
      $('output').textContent = '編輯位置不符，無法重建這一段歷程。';
      pause();
    }
    buttons();
  }
  function pause() {
    stopReplay();
    $('play').textContent = '播放';
  }
  function jump(forward) {
    const index = target(forward);
    if (index !== undefined) {
      pause();
      scrub.value = index;
      frame();
    }
  }
  $('prev').onclick = () => jump(false);
  $('next').onclick = () => jump(true);
  $('jump-type').onchange = buttons;
  scrub.oninput = () => {
    pause();
    frame();
  };
  $('play').onclick = () => {
    if (timer) {
      pause();
      return;
    }
    if (+scrub.value === log.length) scrub.value = 0;
    $('play').textContent = '暫停';
    let last = performance.now();
    let elapsed = s.points[Number(scrub.value) - 1]?.writing || 0;
    timer = setInterval(() => {
      const now = performance.now();
      elapsed += (now - last) * Number($('speed').value);
      last = now;
      let end = Number(scrub.value);
      while (end < log.length && s.points[end].writing <= elapsed) end++;
      if (end !== Number(scrub.value)) {
        scrub.value = end;
        frame();
      }
      if (end === log.length) pause();
    }, 16);
  };
  frame();
}
const playerControls =
  '<div class="replay-controls"><button id="play">播放</button><select id="speed" aria-label="重播速度">' +
  [1, 4, 16, 64].map((n) => '<option value="' + n + '">' + n + '×</option>').join('') +
  '</select>';
function showReport(record) {
  stopReplay();
  $('review').innerHTML =
    '<div class="report-actions"><button id="back-detail">返回單篇歷程</button><button class="primary" id="print">列印或存為 PDF</button></div>' +
    report(record, $('limits').textContent.trim().replace(/\s+/g, ' '), axis);
  $('back-detail').onclick = showReview;
  $('print').onclick = () => window.print();
  $('review').scrollIntoView();
}
export function showReview() {
  stopReplay();
  $('detail-tab').setAttribute('aria-pressed', mode === 'detail');
  $('class-tab').setAttribute('aria-pressed', mode === 'class');
  const choices = previewRecord ? [previewRecord] : records,
    idx = previewRecord ? 0 : current;
  if (!choices.length) {
    $('review').innerHTML =
      '<div class="panel empty"><h2>尚未開啟歷程檔</h2><p>選取檔案或載入合成示範資料，即可檢視摘要與重播。</p></div>';
    return;
  }
  if (mode === 'class') {
    table();
    return;
  }
  const record = choices[idx],
    { pkg, stats: s, check } = record;
  const options = choices
    .map(
      ({ pkg: p }, i) =>
        '<option value="' +
        i +
        '" ' +
        (i === idx ? 'selected' : '') +
        '>' +
        esc(label(p)) +
        (p.synthetic ? '（' + synthetic + '）' : '') +
        '</option>',
    )
    .join('');
  $('review').innerHTML =
    '<div class="review-header"><label>選擇文章<select id="selected">' +
    options +
    '</select></label>' +
    '<div class="review-links"><a href="#timeline">前往時間軸</a><a href="#player">前往重播</a><button id="report">歷程報告</button></div></div>' +
    '<section class="panel"><div class="summary-top">' +
    (pkg.synthetic ? '<span class="tag">' + synthetic + '</span>' : '') +
    '<h2>' +
    esc(label(pkg)) +
    '</h2><p>' +
    esc(pkg.task?.title || '未附作業規範') +
    '</p></div>' +
    (record.bundled ? '<p class="scenario">合成情境　' + esc(pkg.scenario) + '</p>' : '') +
    (!check.ok
      ? '<p class="issue">完整性異常。下列描述依檔內事件計算，請先核對檢查結果。</p>'
      : '') +
    narrative(s) +
    metrics(s) +
    '</section><div class="detail-grid">' +
    integrity(check) +
    '<section class="panel"><div class="panel-head"><h2>閱讀這些數字</h2></div><p class="inset hint">字元數包含歷次新增的文字。外部貼上也可能來自自己的筆記。歷程可搭配學生說明一起閱讀。</p></section></div>' +
    '<section class="panel timeline" id="timeline"><div class="panel-head"><h2>時間軸</h2><select id="axis" aria-label="時間軸刻度"><option value="writing">寫作時間</option><option value="wall">實際時間</option></select></div><div id="chart-area" class="inset"></div></section>' +
    '<section class="panel" id="player"><div class="panel-head"><h2>歷程重播</h2><span class="quantity" id="step"></span></div><div class="inset">' +
    playerControls +
    '<input type="range" id="scrub" aria-label="重播進度" min="0" max="' +
    pkg.log.length +
    '" value="0"></div>' +
    '<div class="jump"><label>跳至 <select id="jump-type"><option value="paste">貼上</option><option value="declaration">聲明</option><option value="session">時段開始</option></select></label>' +
    '<button id="prev">上一筆</button><button id="next">下一筆</button></div><p class="hint" id="event"></p><div class="replay-text" id="output"></div>' +
    '<p class="hint mark-key"><mark class="external">外部貼上</mark> <mark class="moved">文內搬移</mark> <mark class="restored">重貼先前刪除的內容</mark></p>' +
    '<details id="paragraphs"><summary>定稿逐段刪改（' +
    s.paragraphs.length +
    ' 段）</summary>' +
    s.paragraphs
      .map(
        (p, i) =>
          '<div class="entry"><h3>第 ' +
          (i + 1) +
          ' 段 · ' +
          p.rewrites +
          ' 次刪改</h3><p>' +
          esc(p.text) +
          '</p></div>',
      )
      .join('') +
    '</details></div></section>' +
    '<div class="detail-grid"><section class="panel"><div class="panel-head"><h2>最大片段貼上</h2></div><div class="inset"><p class="hint">依外部貼上的字元數列出前三筆。</p>' +
    pasteList(s.largest.slice(0, 3)) +
    '</div></section>' +
    '<section class="panel"><div class="panel-head"><h2>AI 使用聲明</h2></div><div class="inset">' +
    declarationList(pkg) +
    '</div></section></div>';
  $('selected').onchange = (e) => {
    current = Number(e.target.value);
    showReview();
  };
  document.querySelectorAll('.review-links a').forEach(
    (a) =>
      (a.onclick = (e) => {
        e.preventDefault();
        $(a.hash.slice(1)).scrollIntoView();
      }),
  );
  $('report').onclick = () => showReport(record);
  $('axis').value = axis;
  $('axis').onchange = () => {
    axis = $('axis').value;
    $('chart-area').innerHTML = chart(s, axis);
  };
  $('axis').onchange();
  bindPlayer(pkg.log, s, pkg);
}
