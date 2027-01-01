import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {joinedRoomMetadataRoute,parseKnownRoomRevisions,ROOM_METADATA_MAX_AGE_MS} from '../src/joined-room-metadata.mjs';

const parent='community-'+'a'.repeat(64);
const group='subgroup-11111111-1111-1111-1111-111111111111';
const digest=(purpose,value)=>createHmac('sha256','synthetic-only').update(purpose+'\0'+value).digest('hex');
const fixture=(id=parent)=>({id,name:'Synthetic group',kind:id===parent?'wall':'class',
 institution_id:'synthetic-school',institution_name:'Synthetic school',institution_kind:'school',logo_key:'smk',
 email:'never@example.invalid',role:'administrator',can_post:true,memberCount:12,last_body:'private message',session:'private session'});
const validRevision=n=>n.toString(16).padStart(64,'0');
const fail=(status,message)=>{throw Object.assign(Error(message),{status})};
function context({known=[],rows=[fixture()],account='a',expected=account,
 sessionDigest='session-a',enabled=true,method='POST',start=100000,finish=start,sessionExpires=start+90000,sessionFound=true,bodyValue}={}){
 const trace=[],result={};
 let reads=0;
 const db={query:async(sql,args)=>{
  trace.push({sql,args});
  if(sql.startsWith('SELECT expires FROM sessions'))return {rows:sessionFound?[{expires:String(sessionExpires)}]:[]};
  return {rows};
 }};
 return {trace,result,args:{
  path:'/v1/rooms/joined-metadata/sync',req:{method,headers:{'x-schoolday-expected-account':expected}},res:{},
  user:{id:account,email:account+'@example.invalid'},lockAccount:async(_db,email)=>trace.push({lock:email}),transaction:async fn=>fn(db),rate:async(...x)=>trace.push({rate:x}),body:async()=>bodyValue??{known},
  send:(_res,status,data)=>Object.assign(result,{status,data}),fail,clock:()=>reads++===0?start:finish,
  currentDigest:sessionDigest,digest,offlineRoomMetadataEnabled:enabled
 }};
}
test('joined metadata revision list is explicit, bounded and unique',()=>{
 const known=Array.from({length:200},(_,i)=>validRevision(i));
 assert.deepEqual(parseKnownRoomRevisions({known}),known);
 assert.deepEqual(parseKnownRoomRevisions({known:[]}),[]);
 for(const x of [null,[],{}, {known:null},{known:[validRevision(1),validRevision(1)]},{known:[...known,validRevision(200)]},{known:['room-id']},{known:[],account:'a'}]){
  assert.equal(parseKnownRoomRevisions(x),null);
 }
});
test('route is default-off, method and expected account checked before grant SQL',async()=>{
 for(const [options,status] of [[{enabled:false},404],[{method:'GET'},405],[{expected:''},400],[{expected:'b'},409],[{bodyValue:{known:[],roomId:parent}},400]]){
  const c=context(options);await assert.rejects(joinedRoomMetadataRoute(c.args),{status});assert.equal(c.trace.length,0);
 }
 const c=context();c.args.path='/v1/rooms/list';assert.equal(await joinedRoomMetadataRoute(c.args),false);
});
test('authenticated grant is read-only, limited to joined metadata, session-bound and bounded by session expiry',async()=>{
 const c=context({rows:[fixture(),fixture(group)],sessionExpires:140000,finish:101000});
 assert.equal(await joinedRoomMetadataRoute(c.args),true);
 const {data}=c.result;assert.equal(c.result.status,200);assert.equal(data.account,'a');
 assert.equal(data.issuedAt,100000);assert.equal(data.expiresAt,140000);
 assert.equal(data.serverTime,101000);assert.match(data.scope,/^[a-f0-9]{64}$/);
 assert.deepEqual(data.order,data.upserts.map(v=>v.revision));
 assert.deepEqual(Object.keys(data.upserts[0].room).sort(),['id','institutionId','institutionKind','institutionName','kind','logoKey','name']);
 assert.equal(JSON.stringify(data).includes('private message'),false);
 assert.equal(JSON.stringify(data).includes('administrator'),false);
 assert.equal(JSON.stringify(data).includes('session-a'),false);
 const queries=c.trace.filter(x=>x.sql);
 assert.deepEqual(queries[0].args,['session-a','a',100000]);
 assert.equal(c.trace.find(x=>x.lock)?.lock,'a@example.invalid');
 assert.doesNotMatch(queries[0].sql,/FOR SHARE|FOR UPDATE/);
 assert.deepEqual(queries[2].args,['session-a','a',100000]);
 assert.deepEqual(queries[1].args,['a']);
 assert.match(queries[1].sql,/m\.active.*r\.active.*i\.active/s);
 assert.match(queries[1].sql,/parent_member\.active/);
 assert.match(queries[1].sql,/NOT d\.closed/);
 assert.doesNotMatch(queries[1].sql,/messages|subgroup_invites|can_post|memberCount/i);
 const renew=context({rows:[fixture(),fixture(group)],known:data.order});
 await joinedRoomMetadataRoute(renew.args);
 assert.deepEqual(renew.result.data.upserts,[]);assert.deepEqual(renew.result.data.tombstones,[]);
 assert.equal(renew.result.data.expiresAt-renew.result.data.issuedAt,ROOM_METADATA_MAX_AGE_MS);
 const removed=context({rows:[fixture()],known:data.order});await joinedRoomMetadataRoute(removed.args);
 assert.deepEqual(removed.result.data.tombstones,[data.order[1]]);
 assert.equal(JSON.stringify(removed.result.data).includes(group),false);
 const different=context({rows:[fixture()],known:data.order,sessionDigest:'session-b'});
 await joinedRoomMetadataRoute(different.args);
 assert.notEqual(different.result.data.scope,data.scope);
 assert.notEqual(different.result.data.order[0],data.order[0]);
 assert.deepEqual(different.result.data.tombstones,data.order);
});
test('session removal, expiry, backwards clock and slow query fail closed',async()=>{
 for(const options of [{sessionFound:false},{sessionExpires:100000},{finish:99999},{finish:175000},{sessionExpires:101000,finish:101000}]){
  const c=context(options);await assert.rejects(joinedRoomMetadataRoute(c.args),{status:401});assert.equal(c.result.status,undefined);
 }
});
test('malformed metadata is never admitted to a grant; absent entries become tombstones',async()=>{
 const a=context();await joinedRoomMetadataRoute(a.args);
 const malformed=context({rows:[{...fixture(),name:'bad\u0000name'},{...fixture(group),logo_key:'https://evil.invalid/asset'}],known:a.result.data.order});
 await joinedRoomMetadataRoute(malformed.args);
 assert.deepEqual(malformed.result.data.order,[]);assert.deepEqual(malformed.result.data.upserts,[]);
 assert.deepEqual(malformed.result.data.tombstones,a.result.data.order);
});
