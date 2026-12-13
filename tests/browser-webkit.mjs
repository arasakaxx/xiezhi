// WebKit（Safari 引擎）版驗收測試，由 tests/browser.mjs 改寫。
// 不碰系統剪貼簿：剪下、貼上、復原改用合成事件；不測列印對話框與輸出 PDF（headless WebKit 不支援）。
// 執行：PLAYWRIGHT_PATH=<playwright-core 1.64 的 index.mjs> node tests/browser-webkit.mjs [--online-reload]
import { pack } from '../app/core.js';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, stat, mkdtemp, rm } from 'node:fs/promises';
import { resolve, join, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
const { webkit } = await import(
  process.env.PLAYWRIGHT_PATH ? pathToFileURL(process.env.PLAYWRIGHT_PATH) : 'playwright'
);
const root = resolve('dist'),
  prefix = '/xiezhi/',
  requests = [];
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  requests.push(url.pathname);
  const path = resolve(root, url.pathname.slice(prefix.length) || 'index.html');
  try {
    if (!url.pathname.startsWith(prefix) || !path.startsWith(root + '/')) throw Error();
    const bytes = await readFile(path);
    res.writeHead(200, {
      'Last-Modified': (await stat(path)).mtime.toUTCString(),
      'Content-Type': types[extname(path)] || 'text/plain',
    });
    res.end(bytes);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const origin = 'http://127.0.0.1:' + port;
const onlineReload = process.argv.includes('--online-reload');
async function disconnect(ctx) {
  await ctx.setOffline(true);
  if (server.listening) await new Promise((r) => server.close(r));
}
const SHOTS = process.env.SHOT_DIR || resolve('.work/webkit-screenshots');
await mkdir(SHOTS, { recursive: true });
await mkdir(process.env.WORK_DIR || '.work', { recursive: true });
const temp = await mkdtemp(join(process.env.WORK_DIR || resolve('.work'), 'webkit-'));
const launch = () => webkit.launch({ headless: true });
try {
  for (const [name, width, height] of [
    ['desktop', 1440, 900],
    ['mobile', 390, 844],
  ]) {
    if (!server.listening) await new Promise((r) => server.listen(port, '127.0.0.1', r));
    const browser = await launch();
    try {
      console.log(
        'WebKit ' +
          browser.version() +
          ' · ' +
          prefix +
          ' · ' +
          (onlineReload ? '連線重載後再斷線' : '首次重載前關閉伺服器'),
      );
      const ctx = await browser.newContext({
        viewport: { width, height },
        locale: 'zh-TW',
        colorScheme: 'light',
        acceptDownloads: true,
      });
      // 模擬「瀏覽器不保證保留資料」：記錄是否要求持久儲存，並回傳拒絕。
      await ctx.addInitScript(() => {
        window.__persistCalls = 0;
        if (navigator.storage)
          navigator.storage.persist = async () => {
            window.__persistCalls++;
            return false;
          };
      });
      const page = await ctx.newPage(),
        errors = [],
        external = [],
        actionRequests = [];
      let measuring = false;
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(e.message));
      ctx.on('request', (r) => {
        if (/^https?:/.test(r.url()) && !r.url().startsWith(origin + '/')) external.push(r.url());
        if (measuring && /^https?:/.test(r.url())) actionRequests.push(r.url());
      });
      const el = (id) => page.locator('#' + id);
      const wait = async (fn, arg) => page.waitForFunction(fn, arg, { timeout: 8000 });
      const shot = async (kind) => {
        await page.screenshot({
          path: SHOTS + '/' + name + '-' + kind + '.png',
          animations: 'disabled',
        });
      };
      const fits = async () =>
        assert(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          'page overflows horizontally',
        );
      await page.goto(origin + prefix);
      await wait(
        () =>
          navigator.serviceWorker.controller &&
          document.querySelector('#offline').textContent === '已可離線使用' &&
          !document.querySelector('#essay').disabled,
      );
      await page.evaluate(() => document.fonts.ready);
      const baseline = requests.length;
      measuring = true;
      const paper = el('essay'),
        title = '雨後，沿著河堤走';
      const getDownload = async (id, file) => {
        const next = page.waitForEvent('download');
        await el(id).click();
        const dl = await next;
        assert(dl.suggestedFilename().endsWith(file));
        const path = join(temp, name + file);
        await dl.saveAs(path);
        return path;
      };
      await page.getByRole('link', { name: '老師檢視' }).click();
      await el('create-task').click();
      const form = el('task-form');
      await form.locator('[name=title]').fill('河岸觀察與反思');
      await form.locator('[name=due]').fill('2026-12-15');
      await form.locator('[name=修文法]').selectOption('需聲明');
      await form.locator('[name=產生草稿]').selectOption('不可以');
      await form.locator('[name=note]').fill('請保留自己的現場紀錄。');
      const taskPath = await getDownload('save-task', '.xiezhi-task.json');
      const task = JSON.parse(await readFile(taskPath, 'utf8'));
      await page.getByRole('link', { name: '學生寫作' }).click();
      const nextPicker = page.waitForEvent('filechooser');
      await el('open-task').click();
      await (await nextPicker).setFiles(taskPath);
      await el('task-card').getByText(task.title).waitFor();
      await el('task-card').scrollIntoViewIfNeeded();

      await el('title').fill(title);
      await paper.focus();
      await page.keyboard.type('Field notes / x');
      await page.keyboard.press('Backspace');
      // Composition updates temporarily change the native textarea, as an IME does.
      await paper.evaluate((t) => {
        const prefix = t.value;
        t.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
        for (const s of ['ㄕ', '樹']) {
          t.value = prefix + s;
          t.dispatchEvent(new CompositionEvent('compositionupdate', { bubbles: true, data: s }));
          t.dispatchEvent(
            new InputEvent('input', {
              bubbles: true,
              inputType: 'insertCompositionText',
              data: s,
              isComposing: true,
            }),
          );
        }
        t.value = prefix + '樹影';
        t.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '樹影' }));
        t.dispatchEvent(
          new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '樹影' }),
        );
      });
      // WebKit 版：不碰系統剪貼簿；剪下、貼上、復原改用和瀏覽器相同順序的合成事件。
      const synth = (kind, inputType, next, caret, data = null) =>
        paper.evaluate(
          (t, [kind, inputType, next, caret, data]) => {
            if (kind) t.dispatchEvent(new ClipboardEvent(kind, { bubbles: true, cancelable: true }));
            t.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType, data }));
            t.value = next;
            t.setSelectionRange(caret, caret);
            t.dispatchEvent(new InputEvent('input', { bubbles: true, inputType, data }));
          },
          [kind, inputType, next, caret, data],
        );
      // Safari 的輸入法順序：最後一個 input 在 compositionend 之前。
      await paper.evaluate((t) => {
        const prefix = t.value;
        t.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
        for (const s of ['ㄓ', '竹']) {
          t.value = prefix + s;
          t.dispatchEvent(new CompositionEvent('compositionupdate', { bubbles: true, data: s }));
          t.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: s, isComposing: true }));
        }
        t.value = prefix + '與竹';
        t.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromComposition', data: '與竹', isComposing: true }));
        t.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '與竹' }));
      });
      const pasted =
        '\n雨停以後，我沿著河堤走了一段。原本只想記下水位，卻先注意到樹根旁留下的一圈細沙。';
      let cur = await paper.inputValue();
      await synth('paste', 'insertFromPaste', cur + pasted, (cur + pasted).length, pasted);
      let final = 'Field notes / 樹影與竹' + pasted;
      await wait((s) => document.querySelector('#essay').value === s, final);
      await paper.evaluate((t) => t.setSelectionRange(0, 1));
      await synth('cut', 'deleteByCut', final.slice(1), 0);
      await wait(() => document.querySelector('#essay').value.startsWith('ield'));
      await synth(null, 'historyUndo', final, 1);
      await wait((s) => document.querySelector('#essay').value === s, final);
      await synth(null, 'historyRedo', final.slice(1), 0);
      await wait(() => document.querySelector('#essay').value.startsWith('ield'));
      await synth(null, 'historyUndo', final, 1);
      await wait((s) => document.querySelector('#essay').value === s, final);
      await paper.evaluate((t) => t.setSelectionRange(0, 5));
      await synth('cut', 'deleteByCut', final.slice(5), 0);
      await paper.evaluate((t) => t.setSelectionRange(t.value.length, t.value.length));
      await synth('paste', 'insertFromPaste', final.slice(5) + 'Field', final.length, 'Field');
      final = final.slice(5) + 'Field';
      await wait((s) => document.querySelector('#essay').value === s, final);
      await paper.evaluate((t) => {
        t.setSelectionRange(t.value.length - 5, t.value.length);
        t.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true }));
      });
      await el('declare').click();
      await page.locator('[name=tool]').fill('校訂工具');
      await page.locator('[name=purpose]').selectOption('修文法');
      assert((await el('purpose-rule').innerText()).includes('需聲明'));
      await page.locator('#ai-form [name=note]').fill('核對英文用字，保留原來的敘述。');
      await page.getByRole('button', { name: '儲存聲明' }).click();
      await wait(() => document.querySelector('#save').textContent === '已儲存在本機');
      // WebKit 版：Service Worker 接管的頁面上，替身蓋不掉真正的 persist()；
      // 真的 WebKit 會回答「不保證保留」，所以只檢查備份提醒有出現。
      assert(await el('backup-hint').isVisible(), 'shows the backup hint when storage may be cleared');
      await fits();
      const preReload = actionRequests.length;
      assert.deepEqual(requests.slice(baseline), []);
      measuring = false;
      if (!onlineReload) await disconnect(ctx);
      await page.reload();
      await wait(
        (s) =>
          document.querySelector('#essay').value === s &&
          !document.querySelector('#essay').disabled,
        final,
      );
      measuring = true;
      await page.evaluate(() => scrollTo(0, 0));
      await shot('editor');
      await el('task-card').evaluate((e) => e.scrollIntoView({ block: 'start' }));
      assert((await el('task-card').innerText()).includes(task.title));
      await shot('task');
      assert.equal(await el('title').inputValue(), title);
      assert.equal(await el('ai-count').innerText(), '1 筆');
      assert.equal(await readFile(await getDownload('plain', '.txt'), 'utf8'), final);
      const exported = await getDownload('export', '.xiezhi.json'),
        pkg = JSON.parse(await readFile(exported, 'utf8'));
      assert.equal(pkg.text, final);
      assert.deepEqual(pkg.task, task);
      assert(pkg.log.some((e) => e.type === 'copy' && e.text === 'Field'));
      assert.equal(pkg.declarations.length, 1);
      const edits = pkg.log.filter((e) => e.type === 'edit');
      assert.deepEqual(
        edits.filter((e) => e.source === 'ime').map((e) => e.added),
        ['樹影', '與竹'],
      );
      assert(!/[ㄕㄓ]/.test(JSON.stringify(pkg)));
      assert.equal(edits.filter((e) => e.source === 'paste').length, 2);
      for (const s of ['cut', 'undo', 'redo', 'delete'])
        assert(
          edits.some((e) => e.source === s),
          s,
        );
      await el('new').click();
      await el('title').fill('另一篇草稿');
      await el('drafts')
        .getByRole('button', { name: new RegExp(title) })
        .click();
      assert.equal(await paper.inputValue(), final);
      await el('preview').click();
      await page.getByText('完整性通過', { exact: true }).waitFor();
      await page.getByRole('link', { name: '學生寫作' }).click();
      await page.getByRole('link', { name: '老師檢視' }).click();
      await el('files').setInputFiles(exported);
      await wait(() => document.querySelectorAll('#selected option').length === 1);
      await page.getByText('完整性通過', { exact: true }).waitFor();
      await el('scrub').focus();
      await page.keyboard.press('End');
      assert.equal(await el('output').textContent(), final);
      assert.equal(await el('output').locator('mark.external').textContent(), pasted);
      assert.equal(await el('output').locator('mark.moved').textContent(), 'Field');
      assert((await el('review').innerText()).includes('規範要求聲明且已聲明'));
      await el('speed').selectOption('64');
      await el('play').click();
      await wait(() => document.querySelector('#play').textContent === '播放');
      assert.equal(await el('output').textContent(), final);
      for (const kind of ['session', 'paste', 'declaration']) {
        await el('jump-type').selectOption(kind);
        await el('prev').click();
        assert(+(await el('scrub').inputValue()) < pkg.log.length);
        await el('scrub').focus();
        await page.keyboard.press('Home');
        await el('next').click();
        assert(+(await el('scrub').inputValue()) > 0);
        await el('scrub').focus();
        await page.keyboard.press('End');
      }
      await el('report').click();
      const printed = page.locator('.report');
      assert((await printed.innerText()).includes('規範要求聲明且已聲明'));
      assert.equal(await printed.locator('.paste-text').count(), 1);
      assert.equal(await printed.locator('svg[role=img]').count(), 1);
      // WebKit 版：headless WebKit 不觸發列印對話框，也不能輸出 PDF；只檢查列印版面。
      await page.emulateMedia({ media: 'print' });
      assert(!(await page.locator('.top').isVisible()));
      await page.emulateMedia({ media: 'screen' });
      await el('back-detail').click();
      await page.locator('#teacher [data-demo]').click();
      await wait(() => document.querySelectorAll('#selected option').length === 13);
      await el('selected').selectOption({ label: '把一條街翻成兩種語言（英文）（合成示範資料）' });
      assert((await el('review').innerText()).includes('LanguageTool'));
      await el('selected').selectOption({ label: '失物招領的那把傘（合成示範資料）' });
      await el('scrub').focus();
      await page.keyboard.press('End');
      assert.equal(await el('output').locator('mark.restored').count(), 1);
      assert.equal(await el('output').locator('mark.moved').count(), 1);
      assert((await el('review').innerText()).includes('尚無外部貼上紀錄'));
      await el('selected').selectOption({ label: '一個水瓶的高度（合成示範資料）' });
      assert((await el('review').innerText()).includes('規範不允許'));
      await el('selected').selectOption({ label: '溪邊的田野筆記（合成示範資料）' });
      await fits();
      await page.evaluate(() => scrollTo(0, 0));
      await shot('summary');
      await page.locator('.narrative').evaluate((e) => e.scrollIntoView({ block: 'start' }));
      await shot('description');
      await el('axis').selectOption('wall');
      await page.locator('svg[aria-label^=實際時間]').waitFor();
      await el('axis').selectOption('writing');
      await el('scrub').focus();
      await page.keyboard.press('End');
      assert((await el('output').locator('mark').count()) > 0);
      await el('paragraphs').locator('summary').click();
      assert.equal(await el('paragraphs').locator('h3').count(), 5);
      await el('timeline').evaluate((e) => e.scrollIntoView({ block: 'start' }));
      await shot('replay');
      await el('report').click();
      await printed.evaluate((e) => e.scrollIntoView({ block: 'start' }));
      await shot('report');
      await el('back-detail').click();
      await el('selected').selectOption({ label: '被改動的市場筆記（合成示範資料）' });
      await page.getByText('完整性異常', { exact: true }).waitFor();
      await el('class-tab').click();
      const classroom = page.locator('.class-group').filter({ hasText: '12 篇歷程' });
      assert.equal(await classroom.locator('tbody tr').count(), 12);
      await classroom.locator('[data-sort=external]').click();
      await classroom.locator('[data-sort=external]').click();
      assert((await classroom.locator('tbody tr').first().innerText()).includes('溪邊的田野筆記'));
      assert.equal(await page.locator('.class-group').count(), 2);
      await fits();
      await classroom.evaluate((e) => e.scrollIntoView({ block: 'start' }));
      await classroom.screenshot({
        path: SHOTS + '/' + name + '-class.png',
        animations: 'disabled',
      });
      await el('theme').click();
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
      await page.getByRole('link', { name: '使用說明' }).click();
      await fits();
      await page.evaluate((p) => {
        const dt = new DataTransfer();
        dt.items.add(new File([p], '拖曳.xiezhi.json', { type: 'application/json' }));
        window.testDrop = dt;
      }, JSON.stringify(pkg));
      await page.getByRole('link', { name: '老師檢視' }).click();
      await el('drop').evaluate((e) =>
        e.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: window.testDrop })),
      );
      await wait(() => document.querySelectorAll('#selected option').length === 14);
      await page.getByText('完整性通過', { exact: true }).waitFor();
      await el('files').setInputFiles([
        resolve('dist/samples/revision.xiezhi.json'),
        resolve('dist/samples/tampered.xiezhi.json'),
      ]);
      await wait(() => document.querySelectorAll('#selected option').length === 16);
      await el('selected').selectOption({ index: 15 });
      await page.getByText('完整性異常', { exact: true }).waitFor();
      const longLog = Array.from({ length: 3000 }, (_, i) => ({
        type: 'edit',
        at: 1000 + i * 100,
        pos: i,
        removed: '',
        added: i % 47 ? '字' : '雨',
        source: i % 47 ? 'type' : 'paste',
      }));
      const longText = longLog.map((e) => e.added).join('');
      const longFile = await pack({
        id: 'performance',
        title: '長歷程驗收',
        text: longText,
        log: longLog,
      });
      await el('files').setInputFiles({
        name: '長歷程.xiezhi.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(longFile)),
      });
      await wait(() => document.querySelector('#scrub')?.max === '3000');
      await el('speed').selectOption('64');
      await el('play').click();
      const timing = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const gaps = [];
            let last = performance.now();
            function observe(now) {
              gaps.push(now - last);
              last = now;
              if (document.querySelector('#play').textContent === '播放') {
                gaps.sort((a, b) => a - b);
                resolve({ frames: gaps.length, p95: gaps[Math.floor(gaps.length * 0.95)] });
              } else requestAnimationFrame(observe);
            }
            requestAnimationFrame(observe);
          }),
      );
      assert.equal(await el('output').textContent(), longText);
      assert(timing.frames > 30 && timing.p95 < 100, JSON.stringify(timing));
      console.log(width + '×' + height + ' 3000 筆 64× 重播', timing);
      assert.equal(preReload, 0);
      assert.deepEqual(actionRequests, []);
      measuring = false;
      await disconnect(ctx);
      await page.reload();
      await wait(
        () => navigator.serviceWorker.controller && !document.querySelector('#essay').disabled,
      );
      await page.getByRole('link', { name: '學生寫作' }).click();
      assert.equal(await paper.inputValue(), final);
      await page.locator('#student [data-demo]').click();
      await page.getByText('完整性通過', { exact: true }).waitFor();
      await el('selected').selectOption({ label: '被改動的市場筆記（合成示範資料）' });
      await page.getByText('完整性異常', { exact: true }).waitFor();
      await page.getByRole('link', { name: '學生寫作' }).click();
      await paper.click();
      await paper.evaluate((t) => t.setSelectionRange(t.value.length, t.value.length));
      await page.keyboard.type(' Done.');
      assert.equal(await paper.inputValue(), final + ' Done.');
      await wait(() => document.querySelector('#save').textContent === '已儲存在本機');
      await page.reload();
      await wait((s) => document.querySelector('#essay').value === s, final + ' Done.');
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
      const after = requests.slice(baseline);
      console.log('首載後伺服器觀測', after);
      if (onlineReload) assert(after.every((url) => url === prefix + 'sw.js'));
      else assert.deepEqual(after, []);
      // 另一台裝置：開啟剛才匯出的歷程檔接著寫，再匯出一次。
      if (!server.listening) await new Promise((r) => server.listen(port, '127.0.0.1', r));
      const other = await browser.newContext({
        viewport: { width, height },
        locale: 'zh-TW',
        acceptDownloads: true,
      });
      const page2 = await other.newPage(),
        errors2 = [];
      page2.on('pageerror', (e) => errors2.push(e.message));
      page2.on('console', (m) => {
        if (m.type() === 'error') errors2.push(m.text());
      });
      const wait2 = (fn, arg) => page2.waitForFunction(fn, arg, { timeout: 8000 });
      await page2.goto(origin + prefix);
      await wait2(() => !document.querySelector('#essay').disabled);
      const resumeFrom = async (file) => {
        const picker = page2.waitForEvent('filechooser');
        await page2.locator('#resume').click();
        await (await picker).setFiles(file);
      };
      await resumeFrom(exported);
      await wait2((s) => document.querySelector('#essay').value === s, final);
      await page2.locator('#essay').click();
      await page2
        .locator('#essay')
        .evaluate((t) => t.setSelectionRange(t.value.length, t.value.length));
      await page2.keyboard.type(' 續');
      await wait2(() => document.querySelector('#save').textContent === '已儲存在本機');
      const nextExport = page2.waitForEvent('download');
      await page2.locator('#export').click();
      const resumedPath = join(temp, name + '-resumed.xiezhi.json');
      await (await nextExport).saveAs(resumedPath);
      const resumed = JSON.parse(await readFile(resumedPath, 'utf8'));
      assert.equal(resumed.id, pkg.id);
      assert.equal(resumed.text, final + ' 續');
      assert.deepEqual(resumed.integrity.blocks.slice(0, pkg.log.length), pkg.integrity.blocks);
      assert(resumed.log.some((e) => e.type === 'resume' && e.seal === pkg.integrity.seal));
      // 再開一次同一個舊檔：這台裝置的版本較新，應直接開啟，不覆蓋。
      await resumeFrom(exported);
      await wait2((s) => document.querySelector('#essay').value === s, final + ' 續');
      assert.deepEqual(errors2, []);
      await other.close();
      console.log(
        width +
          '×' +
          height +
          ' PASS · 編輯、IME、剪貼、復原重做、草稿還原、匯出匯入、重播、十二份示範、排序、拖放、離線重新載入、換裝置接著寫、備份提醒 · 操作網路請求 0 · 應用資源連線 0 · 主控台錯誤 0 · 截圖 7',
      );
      await ctx.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  if (server.listening) await new Promise((r) => server.close(r));
  await rm(temp, { recursive: true, force: true });
}
