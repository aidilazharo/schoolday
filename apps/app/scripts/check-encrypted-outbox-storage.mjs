// Exercises only fixture records in a disposable Chromium IndexedDB profile.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const profile=await mkdtemp(join(tmpdir(),'schoolday-outbox-storage-'));
const fixturePath='/__local_outbox_fixture__';
const originContent='<!doctype html><html lang="en"><title>Local outbox fixture</title></html>';
const outboxPath='/src/encryptedOutbox.ts';
const row=(id,account,conversation,byte,created)=>({id,account,conversation,ciphertext:byte.repeat(29),created});
const first=row('fixture-one','fixture-account-a','fixture-chat-1','ab',1);
const otherConversation=row('fixture-two','fixture-account-a','fixture-chat-2','cd',2);
const otherAccount=row('fixture-three','fixture-account-b','fixture-chat-1','ef',3);
const scopes=[[first.account,first.conversation],[otherConversation.account,otherConversation.conversation],[otherAccount.account,otherAccount.conversation]];
let server,context,origin,blocked=0;

async function open() {
  context=await chromium.launchPersistentContext(profile,{
    executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined,
    headless:true,serviceWorkers:'block',
  });
  await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin){blocked++;return route.abort();}
    if(url.pathname===fixturePath)return route.fulfill({contentType:'text/html',body:originContent});
    return route.continue();
  });
  await context.routeWebSocket('**/*',socket=>{blocked++; socket.close();});
  const page=context.pages()[0]??await context.newPage();
  await page.goto(origin+fixturePath);
  const worker=page.waitForEvent('worker',{predicate:w=>new URL(w.url()).pathname.endsWith('/liveRepository.worker.ts'),timeout:15000});
  return {page,worker};
}
async function close(){
  await context.close();
  context=null;
}
const run=(page,action,records=[])=>page.evaluate(async ({action,records,scopes,outboxPath})=>{
  const {queueEncryptedMessage,pendingEncryptedMessages,removeEncryptedMessage}=await import(outboxPath);
  if(action==='queue')for(const record of records)await queueEncryptedMessage(record);
  if(action==='ack')for(const record of records)await removeEncryptedMessage(record);
  return Promise.all(scopes.map(scope=>pendingEncryptedMessages(...scope)));
},{action,records,scopes,outboxPath});

try {
  server=await createServer({mode:'pilot',base:'/',server:{host:'127.0.0.1',port:0,hmr:false}});
  await server.listen();
  origin=new URL(server.resolvedUrls.local[0]).origin;
  const initial=await open();
  assert.deepEqual(await Promise.all([run(initial.page,'queue',[first,otherConversation,otherAccount]),initial.worker]).then(([rows])=>rows),
    [[first],[otherConversation],[otherAccount]]);
  await close();

  const reopened=await open();
  assert.deepEqual(await Promise.all([run(reopened.page,'read'),reopened.worker]).then(([rows])=>rows),
    [[first],[otherConversation],[otherAccount]]);
  assert.deepEqual(await run(reopened.page,'ack',[first]),[[],[otherConversation],[otherAccount]]);
  await close();

  const afterAck=await open();
  assert.deepEqual(await Promise.all([run(afterAck.page,'read'),afterAck.worker]).then(([rows])=>rows),
    [[],[otherConversation],[otherAccount]]);
  // A corrupted pre-existing row must not be replayed, and the other
  // account/conversation must remain available. Do not erase evidence.
  const malformed={...first,id:'fixture-malformed',ciphertext:'not hex!'.repeat(8)};
  await assert.rejects(run(afterAck.page,'queue',[malformed]),/Local repository operation failed/);
  const checked=await afterAck.page.evaluate(async ({malformed,otherAccount,outboxPath})=>{
    await new Promise((resolve,reject)=>{
      const request=indexedDB.open('schoolday-live');
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result;
        const tx=db.transaction('encrypted_outbox','readwrite');
        tx.objectStore('encrypted_outbox').add(malformed);
        tx.oncomplete=()=>{db.close();resolve()};
        tx.onerror=()=>{db.close();reject(tx.error)};
      };
    });
    const {pendingEncryptedMessages}=await import(outboxPath);
    let rejected=false;
    try{await pendingEncryptedMessages(malformed.account,malformed.conversation)}catch(error){rejected=String(error).includes('Local repository operation failed')}
    return {rejected,other:await pendingEncryptedMessages(otherAccount.account,otherAccount.conversation)};
  },{malformed,otherAccount,outboxPath});
  assert.deepEqual(checked,{rejected:true,other:[otherAccount]});
  assert.equal(blocked,0);
  console.log('Worker-backed outbox kept synthetic envelopes scoped across browser restarts and persisted only the expected acknowledgement.');
} finally {
  try {if(context)await context.close();}
  finally {try {if(server)await server.close();} finally {await rm(profile,{recursive:true,force:true});}}
}
