import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {planGroupSync,verifyCiphertextChunk,MAX_PAGE,MAX_CHUNK} from '../src/group-sync-plan.mjs';
const entry=(id,kind='message',revision=1,extra={})=>({id,kind,revision,sessionId:'class-session',expiresAt:2000,size:10,sha256:'a'.repeat(64),...extra});
const plan=(local,remote,extra={})=>planGroupSync({sessionId:'class-session',local,remote,now:1000,...extra});
test('bidirectional delta prioritizes text and skips shared content',()=>{
 const a=[entry('shared'),entry('a-video','video'),entry('a-text')],b=[entry('shared'),entry('b-photo','photo'),entry('b-text')];
 const p=plan(a,b);
 assert.deepEqual(p.request.ids,['b-text','b-photo']);assert.deepEqual(p.offer.ids,['a-text','a-video']);
 assert.deepEqual(p.conflicts,[]);
});
test('revisions update only in the missing direction; same revision conflict is quarantined',()=>{
 const p=plan([entry('edit'),entry('conflict')],[entry('edit','message',2),entry('conflict','message',1,{sha256:'b'.repeat(64)})]);
 assert.deepEqual(p.request.ids,['edit']);assert.deepEqual(p.offer.ids,[]);assert.deepEqual(p.conflicts,['conflict']);
});
test('tombstones prevent resurrection even when old peer claims newer revision',()=>{
 const p=plan([entry('deleted','tombstone',2)],[entry('deleted','message',3)]);
 assert.deepEqual(p.request.ids,[]);assert.deepEqual(p.offer.ids,['deleted']);
 const reversed=plan([entry('deleted','message',3)],[entry('deleted','tombstone',2)]);
 assert.deepEqual(reversed.request.ids,['deleted']);assert.deepEqual(reversed.offer.ids,[]);
});
test('expired payloads are not reintroduced; deleted marker remains transferable',()=>{
 const p=plan([entry('old','message',1,{expiresAt:1000})],[entry('old','message',2),entry('expired','photo',1,{expiresAt:999}),entry('deleted','tombstone')]);
 assert.deepEqual(p.request.ids,['deleted']);assert.deepEqual(p.offer.ids,[]);
});
test('budget and media preferences defer files without losing IDs',()=>{
 const p=plan([], [entry('v','video'),entry('p','photo'),entry('m')],{allowVideo:false,byteBudget:10});
 assert.deepEqual(p.request,{ids:['m'],deferred:['p','v'],bytes:10});
 assert.deepEqual(plan([], [entry('v','video'),entry('m')],{allowMedia:false}).request.ids,['m']);
});
test('malformed or cross-session pages, duplicates, oversize and invalid time fail closed',()=>{
 for(const rows of [[entry('x','message',1,{sessionId:'other'})],[entry('x'),entry('x')],[entry('x','message',1,{size:-1})],[entry('x','message',1,{sha256:'wrong'})],Array.from({length:MAX_PAGE+1},(_,i)=>entry('i'+i))])assert.throws(()=>plan([],rows),/Invalid inventory/);
 assert.throws(()=>plan([],[],{now:NaN}),/Invalid sync options/);
});
test('ciphertext chunk verification checks bytes, digest, size and limits',()=>{
 const bytes=Buffer.from('synthetic encrypted chunk');const hash=createHash('sha256').update(bytes).digest('hex');
 assert.equal(verifyCiphertextChunk(bytes,hash,bytes.length),true);
 assert.equal(verifyCiphertextChunk(bytes,'0'.repeat(64),bytes.length),false);
 assert.equal(verifyCiphertextChunk(bytes,hash,bytes.length+1),false);
 assert.equal(verifyCiphertextChunk(new Uint8Array(MAX_CHUNK+1),hash,MAX_CHUNK+1),false);
});
