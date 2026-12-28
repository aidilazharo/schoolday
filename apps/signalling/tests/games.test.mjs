import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {WebSocket} from 'ws';
import {createRelay} from '../server.mjs';
import {createGame,applyGame,snapshot} from '../games.mjs';
test('tic rejects out-of-turn, stale, occupied moves and detects win',()=>{
 const s=createGame('tic'),m=(seat,index,revision=s.revision)=>applyGame(s,seat,{type:'move',index,revision});
 assert.equal(m(1,0),false);assert.ok(m(0,0));assert.equal(m(1,1,0),false);assert.equal(m(1,0),false);
 assert.ok(m(1,3));assert.ok(m(0,1));assert.ok(m(1,4));assert.ok(m(0,2));assert.equal(snapshot(s).winner,'X');assert.equal(m(1,5),false);
});
test('chess legality and checkmate',()=>{const s=createGame('chess'),m=(seat,from,to)=>applyGame(s,seat,{type:'move',from,to,promotion:'q',revision:s.revision});
 assert.equal(m(0,'e2','e5'),false);assert.equal(m(1,'e7','e5'),false);assert.ok(m(0,'f2','f3'));assert.ok(m(1,'e7','e5'));assert.ok(m(0,'g2','g4'));assert.ok(m(1,'d8','h4'));assert.equal(snapshot(s).winner,'Black')});
test('world movement bounded',()=>{const s=createGame('world');assert.equal(applyGame(s,0,{type:'step',x:100}),false);for(let i=0;i<100;i++)assert.ok(applyGame(s,0,{type:'step',direction:'right'}));assert.equal(s.positions[0].x,9);assert.equal(s.positions[1].x,2)});
test('two private peers receive authoritative state',async t=>{
 const origin='http://localhost:5173',relay=createRelay({origins:[origin]});relay.http.listen(0,'127.0.0.1');await once(relay.http,'listening');t.after(()=>relay.close());
 const url='ws://127.0.0.1:'+relay.http.address().port+'/games';
 const peer=async()=>{const w=new WebSocket(url,{origin});await once(w,'open');t.after(()=>w.terminate());return w};
 const a=await peer(),b=await peer(),room=randomBytes(32).toString('hex'),next=async w=>JSON.parse((await once(w,'message'))[0].toString()),join=(w,seat)=>w.send(JSON.stringify({type:'join',room,game:'tic',seat}));
 let aa=next(a);join(a,0);assert.equal((await aa).ready,false);aa=next(a);let bb=next(b);join(b,1);assert.equal((await aa).ready,true);assert.equal((await bb).ready,true);
 aa=next(a);bb=next(b);a.send(JSON.stringify({type:'move',index:4,revision:0}));assert.equal((await aa).state.board[4],'X');assert.equal((await bb).state.board[4],'X');const closed=once(b,'close');a.close();await closed;
});

test('World cutover rejects a new tic room while preserving Chess relay',async t=>{
 const origin='http://localhost:5173',relay=createRelay({origins:[origin],worldCutover:true});
 relay.http.listen(0,'127.0.0.1');await once(relay.http,'listening');t.after(()=>relay.close());
 const url='ws://127.0.0.1:'+relay.http.address().port+'/games';
 const open=async()=>{const w=new WebSocket(url,{origin});await once(w,'open');t.after(()=>w.terminate());return w};
 const a=await open(),next=async w=>JSON.parse((await once(w,'message'))[0].toString());
 const rejection=next(a);a.send(JSON.stringify({type:'join',room:randomBytes(32).toString('hex'),game:'tic',seat:0}));
 assert.equal((await rejection).type,'error');
 const b=await open(),accepted=next(b);b.send(JSON.stringify({type:'join',room:randomBytes(32).toString('hex'),game:'chess',seat:0}));
 const state=await accepted;assert.equal(state.type,'state');assert.equal(state.state.game,'chess');
});
for(const worldCutover of [false,true])test('World rejects room-code and self-asserted student access '+worldCutover,async t=>{
 const origin='http://localhost:5173',relay=createRelay({origins:[origin],worldCutover});
 relay.http.listen(0,'127.0.0.1');await once(relay.http,'listening');t.after(()=>relay.close());
 for(const claims of [{},{role:'student',age:12,consent:true}]){
  const ws=new WebSocket('ws://127.0.0.1:'+relay.http.address().port+'/games',{origin});
  await once(ws,'open');
  const closed=once(ws,'close'),reply=once(ws,'message');
  ws.send(JSON.stringify({type:'join',room:randomBytes(32).toString('hex'),game:'world',seat:0,...claims}));
  assert.deepEqual(JSON.parse((await reply)[0]),{type:'error'});
  assert.equal((await closed)[0],1008);
 }
});
