// Offline Chromium check; run from apps/app with Playwright Chromium installed.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import initSqlJs from 'sql.js';
import {createServer} from 'vite';

const SQL = await initSqlJs();
const db = new SQL.Database();
db.run("CREATE TABLE demo (id INTEGER PRIMARY KEY); INSERT INTO demo VALUES (42)");
const snapshot = Array.from(db.export());
db.close();

const server = await createServer({mode: 'pilot', server: {host: '127.0.0.1', port: 0}});
let browser;
try {
 await server.listen();
 const origin = server.resolvedUrls.local[0];
 browser = await chromium.launch({executablePath: process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE || undefined});
 const context = await browser.newContext({serviceWorkers: 'block'});
 await context.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
 const page = await context.newPage();
 await page.goto(new URL('src/demoSnapshotMigration.ts', origin).href);
 const migrate = async expected => {
  const {stageBrowserDemoSnapshot} = await import('/src/demoSnapshotMigration.ts');
  return stageBrowserDemoSnapshot(async bytes => {
   if (bytes.length !== expected.length || !bytes.every((v, i) => v === expected[i])) throw Error('Fixture mismatch');
  });
 };
 assert.equal(await page.evaluate(migrate, snapshot), 'no-snapshot');
 assert.deepEqual(await page.evaluate(() => indexedDB.databases()), []);
 await page.evaluate(async bytes => {
  await new Promise((resolve, reject) => {
   const request = indexedDB.open('schoolday-sqlite', 1);
   request.onerror = () => reject(request.error);
   request.onupgradeneeded = () => request.result.createObjectStore('database');
   request.onsuccess = () => {
    const db = request.result;
    const tx = db.transaction('database', 'readwrite');
    tx.objectStore('database').put(Uint8Array.from(bytes), 'main');
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onabort = () => { db.close(); reject(tx.error); };
   };
  });
 }, snapshot);
 const another = await context.newPage();
 await another.goto(new URL('src/demoSnapshotMigration.ts', origin).href);
 assert.deepEqual((await Promise.all([page.evaluate(migrate, snapshot), another.evaluate(migrate, snapshot)])).sort(), ['already-staged','staged']);
 const recovered = await page.evaluate(async () => {
  const root = await navigator.storage.getDirectory();
  const file = await (await root.getFileHandle('schoolday-demo-staged-v1.sqlite')).getFile();
  return Array.from(new Uint8Array(await file.arrayBuffer()));
 });
 assert.deepEqual(recovered, snapshot);
 assert.deepEqual(await page.evaluate(async () => await new Promise((resolve, reject) => {
  const request = indexedDB.open('schoolday-sqlite', 1);
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
   const db = request.result;
   const read = db.transaction('database').objectStore('database').get('main');
   read.onsuccess = () => { db.close(); resolve(Array.from(read.result)); };
   read.onerror = () => { db.close(); reject(read.error); };
  };
 })), snapshot);
 console.log('Local Chromium: OPFS staging, concurrent import, and legacy preservation passed');
 const lifecycle = await browser.newContext({serviceWorkers: 'block'});
 await lifecycle.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
 const demo = await lifecycle.newPage();
 await demo.goto(new URL('src/database.ts', origin).href);
 const draft = 'Persisted across restart';
 const writeDraft = async text => {
  const mod = await import('/src/database.ts');
  const db = await mod.openDatabase();
  try { await mod.write(db, mod.accountById(db, 'student'), 'open', text); }
  finally { db.close(); }
 };
 const readDrafts = async () => {
  const mod = await import('/src/database.ts');
  const db = await mod.openDatabase();
  try { return mod.drafts(db, mod.accountById(db, 'student'), 'open').map(row => row.text); }
  finally { db.close(); }
 };
 await demo.evaluate(writeDraft, draft);
 assert.ok(await demo.evaluate(async () => {
  const root = await navigator.storage.getDirectory();
  const file = await (await root.getFileHandle('schoolday-demo-active-v1.sqlite')).getFile();
  return file.size > 100;
 }));
 await demo.evaluate(async () => {
  const root = await navigator.storage.getDirectory();
  const writer = await (await root.getFileHandle('schoolday-demo-active-v1.sqlite')).createWritable();
  await writer.write('incomplete OPFS snapshot');
  await writer.close();
 });
 await demo.reload();
 assert.deepEqual(await demo.evaluate(readDrafts), [draft]);
 assert.equal(await demo.evaluate(async () => {
  const root = await navigator.storage.getDirectory();
  const file = await (await root.getFileHandle('schoolday-demo-active-v1.sqlite')).getFile();
  return file.slice(0, 15).text();
 }), 'SQLite format 3');
 const fallback = await lifecycle.newPage();
 await fallback.addInitScript(() => Object.defineProperty(navigator, 'locks', {value: undefined}));
 await fallback.goto(new URL('src/database.ts', origin).href);
 await fallback.evaluate(writeDraft, 'Saved without OPFS');
 await demo.reload();
 assert.deepEqual((await demo.evaluate(readDrafts)).sort(), [draft, 'Saved without OPFS']);
 assert.deepEqual(await demo.evaluate(async () => {
  const mod = await import('/src/database.ts');
  const older = await mod.openDatabase();
  const newer = await mod.openDatabase();
  try {
   const user = mod.accountById(newer,'student');
   await mod.write(newer,user,'open','Newer writer');
   try { await mod.write(older,user,'open','Stale writer'); }
   catch (error) { return {conflict: /changed in another tab/.test(String(error)), rolledBack: !mod.drafts(older,user,'open').some(r=>r.text==='Stale writer')}; }
   return {conflict: false, rolledBack: false};
  } finally { older.close(); newer.close(); }
 }), {conflict: true, rolledBack: true});
 console.log('Local Chromium: demo writes, restart, corrupt-copy repair, IndexedDB fallback, and stale-write rollback passed');
 const observe = async () => {
  const {watchDemoSnapshotCommit} = await import('/src/demoStorageCoordination.ts');
  window.demoStorageChanged = new Promise((resolve,reject) => {
   const timeout = setTimeout(() => { stop(); reject(Error('No demo invalidation received')); }, 4000);
   const stop = watchDemoSnapshotCommit(() => { clearTimeout(timeout); stop(); resolve(true); });
  });
 };
 const observer = await lifecycle.newPage();
 await observer.goto(new URL('src/database.ts', origin).href);
 await observer.evaluate(observe);
 await demo.evaluate(writeDraft, 'Broadcast refresh fixture');
 assert.equal(await observer.evaluate(() => window.demoStorageChanged), true);
 const storageOnly = await lifecycle.newPage();
 await storageOnly.addInitScript(() => Object.defineProperty(window, 'BroadcastChannel', {value: undefined}));
 await storageOnly.goto(new URL('src/database.ts', origin).href);
 await storageOnly.evaluate(observe);
 await fallback.evaluate(() => Object.defineProperty(window, 'BroadcastChannel', {value: undefined}));
 await fallback.evaluate(writeDraft, 'Storage event fallback fixture');
 assert.equal(await storageOnly.evaluate(() => window.demoStorageChanged), true);
 console.log('Local Chromium: cross-tab invalidation via BroadcastChannel and storage fallback passed');
} finally {
 await browser?.close();
 await server.close();
}
