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
