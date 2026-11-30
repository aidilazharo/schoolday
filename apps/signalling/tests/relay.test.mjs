import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {WebSocket} from 'ws';
import {createRelay} from '../server.mjs';
const origin='http://localhost:5173';
async function start(t){
  const relay=createRelay({origins:[origin]});relay.http.listen(0,'127.0.0.1');await once(relay.http,'listening');t.after(()=>relay.close());
  const url='ws://127.0.0.1:'+relay.http.address().port+'/calls';
  async function peer(){const ws=new WebSocket(url,{origin});await once(ws,'open');t.after(()=>ws.terminate());return ws}
  return {peer,url};
}
const join=(ws,room,role)=>ws.send(JSON.stringify({type:'join',room,role}));
const next=async ws=>JSON.parse((await once(ws,'message'))[0].toString());
test('private two-peer offer and answer, reject duplicate role and close on departure',async t=>{
  const {peer}=await start(t);const a=await peer(),b=await peer(),c=await peer(),room=randomBytes(32).toString('hex');
  join(a,room,'caller');const ar=next(a),br=next(b);join(b,room,'callee');assert.deepEqual(await ar,{type:'ready'});assert.deepEqual(await br,{type:'ready'});
  const refused=next(c);join(c,room,'caller');assert.equal((await refused).type,'error');
  const offer=next(b);a.send(JSON.stringify({type:'offer',sdp:'v=0\r\n'}));assert.equal((await offer).type,'offer');
  const answer=next(a);b.send(JSON.stringify({type:'answer',sdp:'v=0\r\n'}));assert.equal((await answer).type,'answer');
  const closed=once(b,'close');a.close();await closed;
});
test('invalid code and forbidden origin rejected',async t=>{
  const {peer,url}=await start(t);const a=await peer();const refused=next(a);join(a,'guess','caller');assert.equal((await refused).type,'error');
  const b=new WebSocket(url,{origin:'https://untrusted.invalid'});await once(b,'error');b.terminate();
});
test('out-of-order answer is rejected',async t=>{
  const {peer}=await start(t);const a=await peer(),b=await peer(),room=randomBytes(32).toString('hex');
  const ar=next(a),br=next(b);join(a,room,'caller');join(b,room,'callee');await Promise.all([ar,br]);const err=next(b);b.send(JSON.stringify({type:'answer',sdp:'v=0'}));assert.equal((await err).type,'error');
});
