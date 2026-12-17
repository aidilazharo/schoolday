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
 browser = await chromium.launch();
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
} finally {
 await browser?.close();
 await server.close();
}
