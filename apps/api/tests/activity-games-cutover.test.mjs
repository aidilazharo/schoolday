import test from 'node:test';
import assert from 'node:assert/strict';
import {activityRoute} from '../src/activity-games.mjs';

const id='11111111-1111-4111-8111-111111111111';
const unused='22222222-2222-4222-8222-222222222222';
const game=()=>({id,player_x:'x',player_o:null,board:'---------',turn:'X',result:null,revision:0,created:1,updated:1});
function fixture({cutover=true,initial=[]}={}){
 const games=new Map(initial.map(x=>[x.id,{...x}]));
 const writes=[];
 const db={async query(sql,args){
  if(sql.startsWith('INSERT INTO tic_tac_toe_games')){
   writes.push(sql);if(!games.has(args[0]))games.set(args[0],{...game(),id:args[0],player_x:args[1]});return {rows:[]};
  }
  if(sql.includes('to_regclass'))return {rows:[{games:true,quiz:true}]};
  if(sql.includes('SUM(delta)')){assert.match(sql,/FROM tic_tac_toe_games WHERE result IS NOT NULL/);const user=args[0];let total=0;for(const g of games.values())if(g.result&&[g.player_x,g.player_o].includes(user)){const mark=g.player_x===user?'X':'O';total+=g.result==='draw'?0:g.result===mark?1:-1;}return {rows:[{total}]};}
  if(sql.startsWith('SELECT * FROM tic_tac_toe_games WHERE player_x'))return {rows:[...games.values()].filter(g=>g.player_x===args[0]||g.player_o===args[0])};
  throw Error('Unexpected query: '+sql);
 }};
 const one=async(_,sql,args)=>{
  if(sql.includes('to_regclass'))return {name:'tic_tac_toe_games'};
  const g=games.get(args[0]);
  if(sql.includes('FOR UPDATE'))return g;
  if(sql.startsWith('SELECT * FROM tic_tac_toe_games'))return g&&[g.player_x,g.player_o].includes(args[1])?g:null;
  if(sql.startsWith('UPDATE tic_tac_toe_games SET player_o')){writes.push(sql);g.player_o=args[1];g.updated=args[2];return g;}
  if(sql.startsWith('UPDATE tic_tac_toe_games SET board')){writes.push(sql);Object.assign(g,{board:args[1],turn:args[2],result:args[3],revision:g.revision+1,updated:args[4]});return g;}
  throw Error('Unexpected query: '+sql);
 };
 const request=async(action,user,payload,method=payload?'POST':'GET')=>activityRoute({
  path:'/v1/auth/games/tic/'+action,req:{method},res:{},user:{id:user},pool:db,one,
  body:async()=>payload,transaction:fn=>fn(db),rate:async()=>{},send:(_,status,data)=>({status,...data}),
  fail:(status,message)=>{throw Object.assign(new Error(message),{status})},clock:()=>2,worldCutover:cutover
 });
 return {request,games,writes};
}
test('cutover refuses new legacy match without writing any row; owner retry remains idempotent',async()=>{
 const f=fixture({initial:[game()]});
 await assert.rejects(f.request('create','x',{id:unused}),{status:410});
 assert.equal(f.games.size,1);assert.equal(f.writes.length,0);
 assert.equal((await f.request('create','x',{id})).game.id,id);
 await assert.rejects(f.request('create','stranger',{id}),{status:404});
 assert.equal(f.writes.length,0);
 assert.equal((await f.request('list','x')).newGamesAllowed,false);
});
test('cutover retains invitation, safe match completion, historical result and points',async()=>{
 const f=fixture({initial:[game()]});
 await f.request('join','o',{id});
 for(const [user,index,revision] of [['x',0,0],['o',3,1],['x',1,2],['o',4,3],['x',2,4]])await f.request('move',user,{id,index,revision});
 const x=await f.request('list','x'),o=await f.request('list','o');
 assert.equal(x.games[0].result,'X');assert.equal(x.balance,1);assert.equal(o.balance,-1);
 await assert.rejects(f.request(id,'stranger',null,'GET'),{status:404});
 await assert.rejects(f.request('move','o',{id,index:5,revision:5}),{status:409});
 assert.equal(f.games.size,1);assert.equal(f.writes.length,6);
});
test('pre-cutover preserves legacy creation and explicit list capability',async()=>{
 const f=fixture({cutover:false});
 assert.equal((await f.request('create','x',{id})).game.id,id);
 assert.equal((await f.request('list','x')).newGamesAllowed,true);
});
