export const $ = (id) => document.getElementById(id);
export const esc = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const icons = {
  pen: 'M4 20l2-7L16 3l5 5L11 18l-7 2Zm2-7 5 5m3-13 5 5',
  folder: 'M3 7V5h7l2 3h9v11H3V7Z',
  tag: 'M3 4h8l10 10-7 7L3 10V4Zm4 3h.1',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3',
  plus: 'M12 5v14M5 12h14',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l4 2',
  doc: 'M5 3h9l5 5v13H5V3Zm9 0v6h5M8 13h8m-8 4h6',
  moon: 'M20 15A8.5 8.5 0 0 1 9 4a8.5 8.5 0 1 0 11 11Z',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
};
export const icon = (name) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  icons[name] +
  '"/></svg>';
let noticeTimer;
export function notice(msg) {
  clearTimeout(noticeTimer);
  $('notice').textContent = msg;
  $('notice').className = 'notice-on';
  noticeTimer = setTimeout(() => {
    $('notice').textContent = '';
    $('notice').className = '';
  }, 5000);
}
export const date = (at, seconds = false) =>
  new Intl.DateTimeFormat('zh-TW', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: seconds ? '2-digit' : undefined,
    hour12: false,
  }).format(at);
export const duration = (ms) =>
  ms < 60000
    ? Math.floor(ms / 1000) + ' 秒'
    : Math.floor(ms / 60000) + ' 分 ' + (Math.floor(ms / 1000) % 60) + ' 秒';
