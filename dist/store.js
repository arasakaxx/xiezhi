let db;
const req = (r) =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
export async function openStore() {
  const r = indexedDB.open('xiezhi-writing', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('drafts', { keyPath: 'id' });
    r.result.createObjectStore('events');
    r.result.createObjectStore('settings');
  };
  db = await req(r);
}
export function setting(key) {
  return req(db.transaction('settings').objectStore('settings').get(key));
}
export function setSetting(key, value) {
  db.transaction('settings', 'readwrite').objectStore('settings').put(value, key);
}
export async function readDrafts() {
  const tx = db.transaction(['drafts', 'events']);
  const [docs, keys, events] = await Promise.all([
    req(tx.objectStore('drafts').getAll()),
    req(tx.objectStore('events').getAllKeys()),
    req(tx.objectStore('events').getAll()),
  ]);
  const byId = new Map(docs.map((d) => [d.id, { ...d, log: [] }]));
  keys.forEach(([id], i) => byId.get(id)?.log.push(events[i]));
  return byId;
}
// A transaction publishes the latest body and its new operations together.
export function saveDraft(draft, start) {
  const { log, ...meta } = draft,
    tx = db.transaction(['drafts', 'events'], 'readwrite');
  tx.objectStore('drafts').put(meta);
  for (let i = start; i < log.length; i++) tx.objectStore('events').put(log[i], [draft.id, i]);
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
}
