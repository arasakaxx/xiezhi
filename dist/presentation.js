import { describe, axisPositions, pasteLabels } from './analysis.js';
import { declarations } from './core.js';
import { ruleMatch } from './task.js';
import { esc, date, duration } from './ui.js';

export const fields = [
  ['title', '文章'],
  ['active', '有效寫作時間'],
  ['sessions', '寫作時段'],
  ['typed', '鍵入字元'],
  ['pasted', '貼上字元'],
  ['external', '外部貼上次數'],
  ['moved', '文內搬移次數'],
  ['restored', '重貼刪文次數'],
  ['revisions', '刪改次數'],
  ['ai', 'AI 聲明'],
  ['ok', '完整性'],
];
export const badge = (ok) =>
  '<span class="tag ' + (ok ? '' : 'bad') + '">' + (ok ? '完整性通過' : '完整性異常') + '</span>';
export const metrics = (s) =>
  '<dl class="metrics">' +
  fields
    .slice(1, -1)
    .map(
      ([k, label]) =>
        '<div><dt>' +
        label +
        '</dt><dd>' +
        (k === 'active' ? duration(s.active) : s[k]) +
        '</dd>' +
        (Object.hasOwn(s.totals, k)
          ? '<dd class="metric-unit">' + s.totals[k] + ' 字元</dd>'
          : '') +
        '</div>',
    )
    .join('') +
  '</dl>';
export function narrative(s) {
  const { prose, questions } = describe(s);
  return (
    '<section class="narrative"><h3>歷程描述</h3><p>' +
    esc(prose) +
    '</p><h3>可以聊什麼</h3><ul>' +
    questions.map((q) => '<li>' + esc(q) + '</li>').join('') +
    '</ul></section>'
  );
}
export function integrity(check) {
  return (
    '<section class="panel"><div class="panel-head"><h2>完整性檢查</h2>' +
    badge(check.ok) +
    '</div><div class="inset"><p>雜湊鏈與封存摘要　' +
    (check.hashOK ? '相符' : '不符，檔案可能已被修改') +
    '</p><p>重播與定稿　' +
    (check.replayOK ? '逐字相符' : '內容不一致') +
    '</p></div></section>'
  );
}
export function pasteList(items) {
  return (
    items
      .map(
        (p) =>
          '<div class="entry"><h3>' +
          p.n +
          ' 字元</h3><p class="hint">' +
          date(p.at, true) +
          ' · 貼入後編輯 ' +
          p.edits +
          ' 次</p><div class="paste-text">' +
          esc(p.text) +
          '</div></div>',
      )
      .join('') || '<p>尚無外部貼上紀錄</p>'
  );
}
export function declarationList(pkg) {
  return (
    declarations(pkg.log)
      .map(
        (e) =>
          '<div class="entry"><h3>' +
          esc(e.tool) +
          ' · ' +
          esc(e.purpose) +
          '</h3><p>' +
          esc(ruleMatch(pkg.task, e.purpose)) +
          '</p><p class="hint">' +
          date(e.at, true) +
          '</p><p>' +
          esc(e.note) +
          '</p></div>',
      )
      .join('') || '<p>尚無聲明</p>'
  );
}
const symbols = { external: '■', moved: '◆', restored: '●', declaration: '▲' };
function legend(s) {
  return (
    '<div class="legend"><span>━ 文章長度（字元）</span><span>┆ 時段起訖</span>' +
    Object.entries(symbols)
      .map(
        ([k, v]) =>
          '<span class="ink-' +
          k +
          '">' +
          v +
          ' ' +
          (pasteLabels[k] || 'AI 聲明') +
          ' ' +
          (k === 'declaration' ? s.ai : s[k]) +
          '</span>',
      )
      .join('') +
    '</div>'
  );
}
export function chart(s, axis) {
  const pts = s.points,
    positions = axisPositions(pts, axis);
  const maximum = pts.reduce((m, p) => Math.max(m, p.length), 1);
  const x = (i) => (8 + positions[i] * 984).toFixed(2);
  const y = (p) => (144 - (128 * p.length) / maximum).toFixed(2);
  const line = pts.map((p, i) => (i ? 'H' + x(i) + 'V' : 'M' + x(i) + ' ') + y(p)).join('');
  const boundaries = [...new Set([...s.starts, ...s.ends])]
    .map((i) => '<path class="boundary" d="M' + x(i) + ' 8v142"/>')
    .join('');
  const marks = pts
    .map((p, i) => {
      if (!Object.hasOwn(symbols, p.type)) return '';
      const title = (pasteLabels[p.type] || 'AI 聲明') + ' · ' + date(p.at, true);
      return (
        '<text x="' +
        Number(x(i)) / 10 +
        '%" y="' +
        (Number(y(p)) / 155) * 100 +
        '%" dy=".34em" class="ink-' +
        p.type +
        '" text-anchor="middle"><title>' +
        title +
        '</title>' +
        symbols[p.type] +
        '</text>'
      );
    })
    .join('');
  const axisName = axis === 'writing' ? '寫作時間' : '實際時間';
  const range =
    axis === 'writing'
      ? ['0 秒', duration(s.active)]
      : [pts.length ? date(pts[0].at, true) : '', pts.length ? date(pts.at(-1).at, true) : ''];
  return (
    legend(s) +
    '<div class="plot"><div><span>' +
    maximum +
    '</span><span>0</span></div><svg class="chart" role="img" aria-label="' +
    axisName +
    '，' +
    s.sessions +
    ' 個時段，外部貼上 ' +
    s.external +
    ' 次，文內搬移 ' +
    s.moved +
    ' 次，重貼先前刪除的內容 ' +
    s.restored +
    ' 次"><svg width="100%" height="100%" viewBox="0 0 1000 155" preserveAspectRatio="none">' +
    '<path class="gridline" d="M0 16h1000M0 80h1000M0 144h1000"/>' +
    (line
      ? '<path class="area" d="' + line + 'V144H8Z"/><path class="trace" d="' + line + '"/>'
      : '') +
    boundaries +
    '</svg>' +
    marks +
    '</svg></div><div class="chart-labels"><span>' +
    range[0] +
    '</span><span>' +
    range[1] +
    '</span></div>'
  );
}
export function report(record, limits, axis) {
  const { pkg, stats: s, check } = record;
  return (
    '<article class="report"><header><p>寫跡　／　歷程報告' +
    (pkg.synthetic ? '　·　合成示範資料' : '') +
    '</p><h1>' +
    esc(pkg.title || '未命名文章') +
    '</h1><p>' +
    esc(pkg.task?.title || '未附作業規範') +
    '</p></header>' +
    integrity(check) +
    narrative(s) +
    metrics(s) +
    '<section><h2>時間軸 · ' +
    (axis === 'writing' ? '寫作時間' : '實際時間') +
    '</h2>' +
    chart(s, axis) +
    '</section><section><h2>外部貼上明細</h2>' +
    pasteList(s.pastes.filter((p) => p.kind === 'external')) +
    '</section><section><h2>AI 使用聲明與作業規範</h2>' +
    declarationList(pkg) +
    '</section><section><h2>紀錄的限制</h2><p>' +
    esc(limits) +
    '</p></section></article>'
  );
}
