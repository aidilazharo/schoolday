import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRoomHistoryCacheIds,reconcileRoomHistoryCache} from '../src/institution-history.mjs';

const idFor=n=>'81a271ac-7070-4841-955c-'+String(n).padStart(12,'0');
test('room cache reconciliation accepts only up to 100 unique UUIDs',()=>{
 const ids=Array.from({length:100},(_,i)=>idFor(i));
 assert.deepEqual(parseRoomHistoryCacheIds({ids}),ids);
 for(const input of [null,{},[],{ids:[]},{ids:[idFor(1),idFor(1)]},{ids:[...ids,idFor(100)]},
  {ids:[null]},{ids:['id']},{ids:[idFor(2).toUpperCase()]},{ids:[idFor(1)],userId:'another'}]){
  assert.equal(parseRoomHistoryCacheIds(input),null);
 }
});

test('room history cache response discloses only unconfirmed input IDs',async()=>{
 const context={room:'room',userId:'member',sessionDigest:'digest',now:1,ids:[idFor(1),idFor(2)]};
 const result=await reconcileRoomHistoryCache(async(_sql,args)=>{
  assert.deepEqual(args,['member','room',context.ids,'digest',1]);
  return {rows:[{id:idFor(2),text:'not returned'}]};
 },context);
 assert.deepEqual(result,{removeIds:[idFor(1)]});
 assert.deepEqual(await reconcileRoomHistoryCache(async()=>({rows:[{id:null}]}),context),{removeIds:context.ids});
 assert.equal(await reconcileRoomHistoryCache(async()=>({rows:[]}),context),null);
});

test('room cache account binding fails before reading IDs or querying the room',async()=>{
 const {createAccountRoutes}=await import('../src/accounts.mjs');
 const pool={query:async sql=>{
  assert.match(sql,/FROM sessions s JOIN users u/);
  return {rows:[{id:'active-account',email:'fixture@example.invalid'}]};
 }};
 const origin='https://fixture.invalid';
 const route=createAccountRoutes({pool,secret:'a'.repeat(64),sendCode:async()=>{},restrictLogin:false,registrationEnabled:false,institutionRoomsEnabled:true,origins:[origin]});
 const session='b'.repeat(64);
 for(const authentication of [{authorization:'Bearer '+session},{origin,'x-schoolday-client':'web',cookie:'__Host-schoolday_session='+session}]){
  for(const [account,status] of [[undefined,400],['',400],['original-account',409],['active-account, active-account',409]]){
   const reads={count:0};
   const req={method:'POST',headers:{...authentication,'x-schoolday-expected-account':account},async *[Symbol.asyncIterator](){
    reads.count++;yield Buffer.from(JSON.stringify({ids:[idFor(1)]}));
   }};
   req.headers['content-type']='application/json';
   const res={setHeader(){},writeHead(code,headers){this.status=code;this.headers=headers},end(body){this.body=JSON.parse(body)}};
   await route(req,res,'/v1/rooms/fixture/history-cache-reconcile');
   assert.equal(res.status,status);
   assert.equal(res.headers['Cache-Control'],'no-store');
   assert.deepEqual(Object.keys(res.body),['error']);
   assert.equal(reads.count,0);
  }
 }
});
