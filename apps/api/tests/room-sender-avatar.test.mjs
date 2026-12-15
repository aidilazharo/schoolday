import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {roomSenderAvatar} from '../src/avatars.mjs';
const id='12345678-1234-1234-1234-123456789abc';
const bytes=Buffer.from('synthetic-avatar');
const ready={id,object_key:'schoolday/quarantine/'+id,sha256:createHash('sha256').update(bytes).digest('hex'),size_bytes:bytes.length,content_type:'image/jpeg',state:'quarantined',scan_status:'clean'};
function fixture(row=ready,options={}){
 let reads=0;let lookup;
 const pool={query:async()=>({rows:[{ready:true}]})};
 const one=async(_db,sql,args)=>{if(sql.includes('to_regclass'))return {ready:options.schema!==false};lookup={sql,args};return row};
 const storage={available:true,spaces:{getSmall:async()=>{reads++;return options.bytes??bytes}}};
 return {args:{pool,one,storage,viewerId:'viewer',roomId:'room',messageId:id},reads:()=>reads,lookup:()=>lookup};
}
test('only active shared-room members and visible messages can resolve a clean sender avatar',async()=>{
 const f=fixture();
 assert.equal(await roomSenderAvatar(f.args),bytes.toString('base64'));
 assert.deepEqual(f.lookup().args,['viewer','room',id]);
 for(const clause of ['viewer.user_id=$1','viewer.active','sender.user_id=x.sender_id','sender.active','r.active','i.active','x.room_id=$2','x.id=$3','NOT x.hidden','room_message_hides','f.owner_id=a.user_id'])assert.ok(f.lookup().sql.includes(clause),clause);
 assert.equal(f.reads(),1);
});
test('no photo is returned for absent, pending, rejected, missing schema or tampered avatars',async()=>{
 for(const row of [null,{...ready,scan_status:'pending'},{...ready,scan_status:'rejected'},{...ready,content_type:'image/png'}]){
  const f=fixture(row);assert.equal(await roomSenderAvatar(f.args),null);assert.equal(f.reads(),0);
 }
 const absent=fixture(ready,{schema:false});assert.equal(await roomSenderAvatar(absent.args),null);assert.equal(absent.reads(),0);
 const bad=fixture(ready,{bytes:Buffer.from('corrupted')});assert.equal(await roomSenderAvatar(bad.args),null);
 const invalid=fixture();assert.equal(await roomSenderAvatar({...invalid.args,messageId:'invalid'}),null);assert.equal(invalid.reads(),0);
});
