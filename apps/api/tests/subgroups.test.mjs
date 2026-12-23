import test from 'node:test';
import assert from 'node:assert/strict';
import {subgroupInput,subgroupRoute} from '../src/subgroups.mjs';
test('only valid categories and bounded names are accepted',()=>{assert.deepEqual(subgroupInput({name:' Class A ',kind:'class'}),{name:'Class A',kind:'class'});for(const b of [{name:'A',kind:'class'},{name:'Group',kind:'wall'},{name:'A\nB',kind:'class'}])assert.equal(subgroupInput(b),null)});
test('nonmembers cannot discover sub-groups',async()=>{await assert.rejects(subgroupRoute({req:{method:'GET'},path:'/v1/rooms/community-'+'a'.repeat(64)+'/subgroups',user:{id:'user'},one:async()=>null,fail:(status,message)=>{throw Object.assign(Error(message),{status})}}),{status:404})});

const id='subgroup-11111111-1111-1111-1111-111111111111';
async function submit({action='join',closed=true,privateGroup=true,invited=false,actor=null,exists=true}={}){
 const writes=[];
 const db={query:async sql=>{if(!sql.startsWith('SELECT pg_advisory'))writes.push(sql)}};
 await subgroupRoute({
  req:{method:'POST'},res:{},path:'/v1/rooms/community-'+'a'.repeat(64)+'/subgroups',
  user:{id:'user'},pool:db,transaction:fn=>fn(db),rate:async()=>{},clock:()=>1,
  body:async()=>({action,id}),send:(_,status)=>assert.equal(status,200),
  fail:(status,message)=>{throw Object.assign(Error(message),{status})},
  one:async(_,sql)=>{
   if(sql.startsWith('SELECT m.role'))return {role:'member',institution_id:'school'};
   if(sql.includes('to_regclass'))return {ready:true};
   if(sql.startsWith('SELECT r.id'))return exists?{id,private:privateGroup,closed}:null;
   if(sql.startsWith('SELECT role,active'))return actor;
   if(sql.startsWith('SELECT user_id FROM subgroup_invites'))return invited?{user_id:'user'}:null;
   assert.fail(sql);
  }
 });
 return writes;
}
test('hidden private groups respond like absent groups even after closing or revocation',async()=>{
 for(const action of ['join','invite','remove','close']){
  for(const state of [{exists:false},{closed:false},{closed:true},{actor:{active:false,role:'administrator'}}]){
   await assert.rejects(submit({action,...state}),{status:404,message:'Group unavailable'});
  }
 }
});
test('authorized readers see closure and rejoining requires a fresh private invitation',async()=>{
 for(const state of [{privateGroup:false},{actor:{active:true}},{invited:true}]){
  await assert.rejects(submit(state),{status:409,message:'Academic session closed'});
 }
 const actor={active:false};
 await assert.rejects(submit({closed:false,privateGroup:false,actor}),{status:403});
 const writes=await submit({closed:false,actor,invited:true});
 assert.equal(writes.length,2);
 assert.match(writes[0],/^UPDATE institution_room_members SET active=true/);
 assert.match(writes[1],/^DELETE FROM subgroup_invites/);
});

test('catalogue revisions are account and parent scoped, bounded and unique',async()=>{
 const sync=async(known,user='one',parent='a',expires='1100')=>{
  let result;
  await subgroupRoute({
   req:{method:'POST'},res:{},path:'/v1/rooms/community-'+parent.repeat(64)+'/subgroups',
   user:{id:user,expires},clock:()=>100,rate:async()=>{},body:async()=>({action:'sync',known}),
   one:async(_,sql)=>sql.startsWith('SELECT m.role')?{role:'member',institution_id:'school'}:{ready:true},
   transaction:fn=>fn({query:async()=>({rows:[{id,name:'Class A',session:'2026'}]})}),
   send:(_,status,data)=>{assert.equal(status,200);result=data},
   fail:status=>{throw Object.assign(Error(),{status})}
  });
  return result;
 };
 const {order,sessionRemainingMs}=await sync();
 assert.equal(sessionRemainingMs,1000);
 for(const expires of [100,99,'invalid'])await assert.rejects(sync([],'one','a',expires),{status:401});
 assert.equal(order.length,1);
 for(const result of [await sync(order,'two'),await sync(order,'one','b')]){
  assert.deepEqual(result.tombstones,order);
  assert.notDeepEqual(result.order,order);
  assert.equal(result.upserts.length,1);
 }
 for(const bad of [null,{},[id],[...order,...order],Array.from({length:201},(_,i)=>i.toString(16).padStart(64,'0'))]){
  await assert.rejects(sync(bad),{status:400});
 }
});

test('catalogue reads reject parent revocation between initial admission and snapshot',async()=>{
 for(const method of ['GET','POST']){
  const db={query:async()=>assert.fail('must not load revoked groups')};
  let locked=false;
  await assert.rejects(subgroupRoute({
   req:{method},path:'/v1/rooms/community-'+'a'.repeat(64)+'/subgroups',
   user:{id:'member'},pool:db,transaction:fn=>fn(db),rate:async()=>{},
   body:async()=>({action:'sync',known:['b'.repeat(64)]}),
   one:async(_,sql)=>{
    if(sql.includes('to_regclass'))return {ready:true};
    if(sql.includes('FOR SHARE')){locked=true;return null}
    return {role:'administrator',institution_id:'school'};
   },
   send:()=>assert.fail('no catalogue or permissions after revocation'),
   fail:(status,message)=>{throw Object.assign(Error(message),{status})}
  }),{status:404,message:'Group unavailable'});
  assert.ok(locked);
 }
});
