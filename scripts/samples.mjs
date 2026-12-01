import { pack } from '../app/core.js';
import { essays } from './essays.mjs';

const task = {
  format: 'xiezhi-task/1',
  id: 'general-education-fieldnotes',
  title: '通識課｜重看一處日常空間',
  due: '2026-09-14',
  rules: { 找資料: '可以', 修文法: '需聲明', 翻譯: '需聲明', 產生草稿: '不可以', 其他: '需聲明' },
  note: '請從一次親身觀察出發，寫下細節、原先的看法，以及回訪後改變的想法。可用中文或英文。',
};
const roster = [
  ['revision', '放學以後的市場', '分四天起草，逐段刪去早期解釋，再寫入回訪時觀察到的細節。'],
  ['night', '末班車前的幾分鐘', '截止前一晚坐下寫完，中間停筆構思，改過錯字。'],
  ['outline', '階梯旁的另一條路', '先列五行提綱，隔天回來逐行展開成段落。'],
  ['notes', '溪邊的田野筆記', '分批貼入自己的觀察筆記，再改寫各段開頭，最後補寫結尾。'],
  ['paste', '收餐口的三個桶', '鍵入開頭，再一次貼入在別處整理的內文，貼後只修一處並補上結尾。'],
  ['onepass', '雨後的操場', '先在心裡構思，坐下後從頭依序鍵入，途中停筆思考。'],
  ['research', '聽見一本書落下', '分三天寫作，聲明用工具找資料，後來回到館內核對用詞。'],
  ['grammar', '圖書館的門聲（英文）', '英語非母語學生分次鍵入英文，聲明使用文法工具後修訂動詞。'],
  [
    'declared',
    '把一條街翻成兩種語言（英文）',
    '英語非母語學生分次鍵入英文，先聲明翻譯，再聲明修文法。',
  ],
  ['aidraft', '一個水瓶的高度', '聲明以工具產生草稿並貼入五段初稿，跨日逐段改寫為現場觀察。'],
  ['restore', '失物招領的那把傘', '先寫片段再剪下移到後面，刪除一句疑問後重貼，最後接著寫完。'],
];

function editor(start, seed, pace) {
  let time = start,
    text = '';
  const log = [];
  function random(max) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % max;
  }
  function emit(type, fields = {}, delay = 600) {
    time += delay;
    log.push({ type, at: time, ...fields });
  }
  function edit(pos, removed, added, source = 'type') {
    if (pos < 0 || text.slice(pos, pos + removed.length) !== removed)
      throw Error('示範編輯位置錯誤');
    const pause = random(21) === 0 ? 4000 + random(19000) : 0;
    emit('edit', { pos, removed, added, source }, pace * (450 + random(2200) + pause));
    text = text.slice(0, pos) + added + text.slice(pos + removed.length);
  }
  function write(value, pos = text.length) {
    for (let i = 0; i < value.length;) {
      const burst = value.slice(i, i + (random(5) === 0 ? 2 : 1));
      edit(pos + i, '', burst);
      i += burst.length;
    }
  }
  function next() {
    emit('blur');
    emit('end');
    emit('start', {}, 86400000 - 1800000 + random(3600000));
    emit('focus');
  }
  function replace(from, to) {
    const pos = text.indexOf(from);
    edit(pos, from, '', 'delete');
    write(to, pos);
  }
  function declare(tool, purpose, note) {
    emit('declaration', { tool, purpose, note });
  }
  emit('start');
  emit('focus');
  return {
    log,
    get text() {
      return text;
    },
    write,
    edit,
    replace,
    next,
    declare,
    emit,
  };
}

function script(id, parts, d) {
  const append = (p, i) => d.write((i ? '\n\n' : '') + p);
  if (id === 'outline' || id === 'aidraft') {
    const seeds =
      id === 'outline'
        ? ['誰坐在石階上', '中午的觀察', '推車繞了多遠', '怎麼畫圖', '雨後再訪']
        : [
            '水是公共生活的基礎。校園提供了便利的飲水設施，支持每位學生的日常需求。',
            '使用者應耐心排隊，共同維持安全的使用環境。',
            '定期維護和公告可以讓設備長期發揮效果。',
            '我們可以從生活的小地方開始，珍惜得來不易的水資源。',
            '人人養成良好的習慣，就能創造一個友善的校園。',
          ];
    if (id === 'outline') d.write(seeds.join('\n\n'));
    else {
      d.declare('文字生成工具', '產生草稿', '以飲水機為題要求初稿，保留紀錄，再用實地筆記改寫。');
      d.edit(0, '', seeds.join('\n\n'), 'paste');
    }
    d.next();
    parts.forEach((p, i) => {
      if (i === 3) d.next();
      d.replace(seeds[i], p);
    });
  } else if (id === 'notes') {
    parts.forEach((p, i) => {
      if (i === 2 || i === 4) d.next();
      if (i) d.write('\n\n');
      if (i === 4) {
        d.write(p);
        return;
      }
      const lead = p.indexOf('。') + 1;
      const headings = ['手機筆記整理。', '轉彎處看見釣客。', '把輪胎看錯了。', '同學問了方向。'];
      d.edit(d.text.length, '', headings[i] + p.slice(lead), 'paste');
      d.replace(headings[i], p.slice(0, lead));
    });
  } else if (id === 'paste') {
    append(parts[0], 0);
    d.next();
    const block = '\n\n' + parts.slice(1, 4).join('\n\n');
    d.edit(d.text.length, '', block.replace('紙巾', '紙金'), 'paste');
    d.replace('紙金', '紙巾');
    append(parts[4], 4);
  } else if (id === 'restore') {
    d.write(parts[1] + '\n\n');
    d.write(parts[0] + '\n\n');
    d.next();
    const moved = parts[1] + '\n\n';
    d.edit(0, moved, '', 'cut');
    d.edit(d.text.length, '', moved, 'paste');
    d.write(parts[2]);
    append(parts[3], 3);
    const line = parts[3].split('。')[2] + '。',
      at = d.text.indexOf(line);
    d.edit(at, line, '', 'delete');
    d.next();
    d.edit(at, '', line, 'paste');
    append(parts[4], 4);
  } else {
    const rough = [
      '我以為把人分類就能描述市場。',
      '每一個攤位都很有秩序。',
      '我把走道畫成兩條平行線。',
      '我覺得每個人都熟悉規矩。',
      '我應該多去幾次看看。',
    ];
    parts.forEach((p, i) => {
      if (
        !['night', 'onepass'].includes(id) &&
        (i === 1 || i === 3 || (id === 'revision' && i === 4))
      )
        d.next();
      if (id === 'research' && i === 1)
        d.declare('搜尋助手', '找資料', '列出查詢詞，再到圖書館查設備說明。');
      if (id === 'grammar' && i === 2)
        d.declare('LanguageTool', '修文法', '檢查動詞搭配並比較兩種用法。');
      if (id === 'declared' && i === 1)
        d.declare('翻譯工具', '翻譯', '比較騎樓的翻譯，請同學看圖確認。');
      if (id === 'declared' && i === 3)
        d.declare('LanguageTool', '修文法', '檢查方向描述的介系詞。');
      if (id === 'revision') {
        const boundary = p.indexOf('。') + 1;
        append(rough[i] + p.slice(boundary), i);
        d.replace(rough[i], p.slice(0, boundary));
        const sentence = p.slice(boundary).split('。')[0] + '。';
        d.replace(sentence, '我在圖上留了一個記號。');
        d.replace('我在圖上留了一個記號。', sentence);
      } else if (id === 'grammar' && i === 2) {
        append(p.replace('used', 'use'), i);
        d.replace('draft use', 'draft used');
      } else {
        if (id === 'night' && i === 2) {
          d.write('侯');
          d.edit(d.text.length - 1, '侯', '', 'delete');
        }
        append(p, i);
      }
    });
  }
}
export async function examples() {
  const result = [];
  for (const [i, [id, title, scenario]] of roster.entries()) {
    const text = essays[id === 'declared' ? 'translate' : id];
    const d = editor(
      id === 'night' ? Date.UTC(2026, 8, 13, 13, 15) : Date.UTC(2026, 8, 7, 1, i * 13),
      i + 1,
      id === 'night' ? 3 : 1,
    );
    script(id, text.split('\n\n'), d);
    if (d.text !== text) throw Error('合成定稿不符：' + id);
    d.emit('blur');
    d.emit('end');
    result.push(await pack({ id, title, task, text, log: d.log, synthetic: true, scenario }));
  }
  const copy = await pack({
    ...result[0],
    id: 'tampered',
    title: '被改動的市場筆記',
    scenario: '複製市場作業，封存後只更改定稿的一個字。',
  });
  copy.text = copy.text.replace('市場', '市集');
  return [...result, copy];
}
