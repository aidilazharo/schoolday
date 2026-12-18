// Retained fictional demo only. No live app routes, accounts or stored data.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import initSqlJs from 'sql.js';
import {createServer} from 'vite';

const html='/__schoolday-demo-migration.html';
const entry='/__schoolday-demo-migration.js';
const fixtureModule='\0schoolday-demo-migration-fixture';
const signal='schoolday-sd009-fixture';
const originalText='Legacy fixture message';
const staleText='Mirror fixture message';
const canonicalName='schoolday-sqlite';
const mirrorName='schoolday-demo-active-v1.sqlite';
const SQL=await initSqlJs();
const bytesFor=text=>{
 const db=new SQL.Database();
 try{
  db.run(`CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,sample INTEGER NOT NULL,salt TEXT,password_hash TEXT);
   CREATE TABLE roles(user_id TEXT NOT NULL,role TEXT NOT NULL,PRIMARY KEY(user_id,role));
   CREATE TABLE channels(id TEXT PRIMARY KEY,title TEXT NOT NULL,position INTEGER NOT NULL);
   CREATE TABLE memberships(user_id TEXT NOT NULL,channel_id TEXT NOT NULL,PRIMARY KEY(user_id,channel_id));
   CREATE TABLE space_messages(id TEXT PRIMARY KEY,channel_id TEXT NOT NULL,author_id TEXT NOT NULL,body TEXT NOT NULL,created_at INTEGER NOT NULL);
   INSERT INTO users VALUES ('student','Fixture learner','fixture@example.invalid',1,NULL,NULL);
   INSERT INTO roles VALUES ('student','Student');
   INSERT INTO channels VALUES ('class','Class 5A Wall',0);
   INSERT INTO memberships VALUES ('student','class');`);
  db.run('INSERT INTO space_messages VALUES (?,?,?,?,?)',['legacy-fixture','class','student',text,1795824485000]);
  return Array.from(db.export());
 }finally{db.close()}
};
const source=bytesFor(originalText),stale=bytesFor(staleText);
assert.equal(source.length,stale.length);
assert.notDeepEqual(source,stale);
const server=await createServer({
 mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','sql.js','chess.js','qrcode']},
 plugins:[{
  name:'disposable-demo-migration-fixture',
  configureServer(vite){
   vite.middlewares.use(html,(_req,res)=>{
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.end('<!doctype html><title>Local demo migration</title><div id="root"></div><script type="module" src="'+entry+'"></script>');
   });
  },
  resolveId(id){if(id===entry)return fixtureModule;},
  load(id){
   if(id===fixtureModule)return `
    import {createElement} from 'react';
    import {createRoot} from 'react-dom/client';
    import {DemoWorkspace} from '/src/DemoWorkspace.tsx';
    createRoot(document.getElementById('root')).render(createElement(DemoWorkspace));
   `;
  },
  transform(code,id){
   if(id.endsWith('/src/database.ts')){
    return 'if (typeof document !== "undefined") throw Error("Demo SQLite evaluated in the UI");\n'+code;
   }
   if(id.endsWith('/src/demoSnapshotPersistence.ts')){
    // Runtime injections are loaded only by this test's Vite config, and
    // intercepted at browser API boundaries; all actual storage is disposable.
    const faultShim=`
     if(typeof document==='undefined'){
      const control=new BroadcastChannel(${JSON.stringify(signal)});
      let fault='';
      control.onmessage=event=>{
       if(event.data?.type==='set-fault'){
        fault=event.data.fault;control.postMessage({type:'ack',id:event.data.id});
       }
      };
      const writable=FileSystemFileHandle.prototype.createWritable;
      FileSystemFileHandle.prototype.createWritable=async function(...args){
       const stream=await writable.apply(this,args);
       if(fault!=='opfs-close'||this.name!==${JSON.stringify(mirrorName)})return stream;
       return {
        write:data=>stream.write(data),abort:()=>stream.abort(),
        close:async()=>{throw new DOMException('Synthetic OPFS quota failure','QuotaExceededError')}
       };
      };
      const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(value,key){
       if(fault==='indexeddb-write'&&this.transaction.db.name===${JSON.stringify(canonicalName)}&&this.name==='database'&&key==='main')
        throw new DOMException('Synthetic IndexedDB quota failure','QuotaExceededError');
       return put.call(this,value,key);
      };
     }
    `;
    return faultShim+'\n'+code;
   }
  },
 }],
});

async function storage(page){
 return page.evaluate(async ({canonicalName,mirrorName})=>{
  const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  const data=await new Promise((resolve,reject)=>{
   const open=indexedDB.open(canonicalName,1);
   open.onerror=()=>reject(open.error);
   open.onsuccess=()=>{
    const db=open.result, tx=db.transaction('database','readonly'), value=tx.objectStore('database').get('main');
    tx.oncomplete=()=>{db.close();resolve(value.result);};
    tx.onabort=()=>{db.close();reject(tx.error);};
   };
  });
  const root=await navigator.storage.getDirectory();
  const file=await (await root.getFileHandle(mirrorName)).getFile();
  return {canonical:await digest(data),mirror:await digest(await file.arrayBuffer())};
 },{canonicalName,mirrorName});
}
async function fault(page,fault){
 await page.evaluate(({fault,signal})=>new Promise((resolve,reject)=>{
  const control=new BroadcastChannel(signal),id=crypto.randomUUID();
  const timer=setTimeout(()=>{control.close();reject(Error('Demo worker fault control timed out'));},5000);
  control.onmessage=event=>{
   if(event.data?.type!=='ack'||event.data.id!==id)return;
   clearTimeout(timer);control.close();resolve();
  };
  control.postMessage({type:'set-fault',id,fault});
 }),{fault,signal});
}
let browser;
try{
 await server.listen();
 const origin=server.resolvedUrls.local[0];
 browser=await chromium.launch(process.env.SCHOOLDAY_TEST_CHROMIUM?{executablePath:process.env.SCHOOLDAY_TEST_CHROMIUM}:{});
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:960}});
 const external=[];
 await context.route('**/*',route=>{
  if(new URL(route.request().url()).origin===new URL(origin).origin)return route.continue();
  external.push(route.request().url());return route.abort();
 });
 const page=await context.newPage();
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(new URL('/src/demoSnapshotMigration.ts',origin).href);
 await page.evaluate(async ({source,stale,canonicalName,mirrorName})=>{
  await new Promise((resolve,reject)=>{
   const open=indexedDB.open(canonicalName,1);
   open.onupgradeneeded=()=>open.result.createObjectStore('database');
   open.onerror=()=>reject(open.error);
   open.onsuccess=()=>{
    const db=open.result,tx=db.transaction('database','readwrite');
    tx.objectStore('database').put(Uint8Array.from(source),'main');
    tx.oncomplete=()=>{db.close();resolve();};
    tx.onabort=()=>{db.close();reject(tx.error);};
   };
  });
  const root=await navigator.storage.getDirectory();
  const writer=await (await root.getFileHandle(mirrorName,{create:true})).createWritable();
  await writer.write(Uint8Array.from(stale));
  await writer.close();
 },{source,stale,canonicalName,mirrorName});
 const hash=bytes=>createHash('sha256').update(Uint8Array.from(bytes)).digest('hex');
 assert.deepEqual(await storage(page),{canonical:hash(source),mirror:hash(stale)});
 console.log('Seeded same-size conflicting legacy and OPFS snapshots');
 await page.goto(new URL(html,origin).href);
 await page.locator('#sample option[value=student]').waitFor({state:'attached',timeout:8000}).catch(async error=>{
  throw Error('Demo sign-in fixture not ready: '+(await page.locator('body').innerText()).slice(0,500)+'; '+errors.join('; '),{cause:error});
 });
 await page.locator('#sample').selectOption('student');
 const openClass=()=>page.locator('button[data-channel=class]').click();
 const seen=text=>page.locator('.message-body').getByText(text,{exact:true});
 await openClass();
 await seen(originalText).waitFor();
 assert.equal(await seen(staleText).count(),0);
 const repaired=await storage(page);
 assert.deepEqual(repaired.mirror,repaired.canonical);
 assert.notEqual(repaired.canonical,hash(stale));
 console.log('Legacy demo launched through its worker; mirror reconciled');

 const send=async text=>{
  const composer=page.locator('.timeline-composer textarea');
  await composer.fill(text);await composer.press('Enter');
 };
 await fault(page,'opfs-close');
 const fallbackText='IndexedDB survives OPFS commit failure';
 await send(fallbackText);
 await seen(fallbackText).waitFor();
 const failedMirror=await storage(page);
 assert.deepEqual(failedMirror.mirror,repaired.mirror);
 assert.notDeepEqual(failedMirror.canonical,repaired.canonical);
 await page.reload();
 await openClass();
 await seen(fallbackText).waitFor();
 const persisted=await storage(page);
 // SQLite may rewrite snapshot metadata when it reruns migration statements.
 // Visible rows verify semantic recovery; compare the current committed mirror.
 assert.equal(persisted.mirror,persisted.canonical);
 console.log('Recovered the committed data after an injected OPFS close failure');

 await fault(page,'indexeddb-write');
 const unsaved='Uncommitted quota failure';
 await send(unsaved);
 await page.getByRole('alert').filter({hasText:'Demo database operation failed'}).waitFor();
 assert.equal(await seen(unsaved).count(),0);
 assert.deepEqual(await storage(page),persisted);
 await fault(page,'');
 await send('Retry succeeds without replay');
 await seen('Retry succeeds without replay').waitFor();
 await page.reload();
 await openClass();
 await seen('Retry succeeds without replay').waitFor();
 await seen(originalText).waitFor();
 assert.equal(await seen(unsaved).count(),0);
 assert.deepEqual(errors,[]);
 assert.deepEqual(external,[]);
 console.log('Demo migration UI: same-size stale OPFS rejected; legacy IndexedDB preserved and mirrored; OPFS close abort and IndexedDB quota rollback passed without replay or external traffic.');
}finally{
 await browser?.close();
 await server.close();
}
