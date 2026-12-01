import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';
import { cp, mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { examples } from './samples.mjs';
const source = new URL('../app/', import.meta.url);
const out = new URL('../dist/', import.meta.url);
await mkdir(out, { recursive: true });
await cp(source, out, { recursive: true });
const samples = await examples();
await mkdir(new URL('samples/', out), { recursive: true });
for (const p of samples)
  await writeFile(
    new URL('samples/' + p.id + '.xiezhi.json', out),
    JSON.stringify(p, null, 2) + '\n',
  );
await writeFile(
  new URL('samples.js', out),
  'export const samples = ' + JSON.stringify(samples) + ';\n',
);
const files = (await readdir(source, { recursive: true, withFileTypes: true }))
  .filter((e) => e.isFile())
  .map((e) => relative(fileURLToPath(source), join(e.parentPath, e.name)).split('\\').join('/'))
  .concat(
    'samples.js',
    samples.map((p) => 'samples/' + p.id + '.xiezhi.json'),
  )
  .sort();
const h = createHash('sha256');
for (const f of files) h.update(f).update(await readFile(new URL(f, out)));
const version = h.digest('hex').slice(0, 16);
await writeFile(
  new URL('sw.js', out),
  `const prefix='xiezhi:'+self.registration.scope+':';
const cacheName=prefix+'${version}';
const assets=${JSON.stringify(files)};
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const cache=await caches.open(cacheName);
  await cache.addAll(assets.map(f=>new Request(new URL(f,self.registration.scope),{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const key of await caches.keys()) if(key.startsWith(prefix)&&key!==cacheName) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    const target=new URL(e.request.url);
    if(e.request.mode==='navigate'&&target.pathname===new URL(self.registration.scope).pathname) target.pathname+='index.html';
    target.search='';
    return await cache.match(target)||Response.error();
  })());
});
`,
);
console.log(
  '建置完成：' +
    files.length +
    ' 個離線資源，' +
    samples.length +
    ' 份合成示範資料，版本 ' +
    version,
);
