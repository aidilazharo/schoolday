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
