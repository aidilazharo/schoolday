import assert from 'node:assert/strict';
import {test} from 'node:test';
import {communityRoute} from '../src/community-groups.mjs';

test('queued group joins cannot cross a browser cookie account change', async () => {
 const writes=[];
 const args={
  req:{method:'POST',headers:{'x-schoolday-expected-account':'original-user'}},
  path:'/v1/rooms/community/join',
  u:{id:'different-user'},
  one:async()=>{writes.push('read');return {}},
  transaction:async()=>{writes.push('transaction')},
  rate:async()=>{writes.push('rate')},
  fail:(status,message)=>{throw Object.assign(Error(message),{status})},
 };
 await assert.rejects(()=>communityRoute(args), {status:409});
 assert.deepEqual(writes,[]);

 // Existing native clients without the header and a correctly bound new
 // client both continue through the ordinary institution validation path.
 for(const headers of [{},{'x-schoolday-expected-account':'different-user'}]){
  await assert.rejects(()=>communityRoute({...args,req:{...args.req,headers},body:async()=>({institutionId:'not-present'})}), {status:404});
 }
});

test('community join preflight allows the account-binding header', async () => {
 const {createAccountRoutes}=await import('../src/accounts.mjs');
 const origin='https://schoolday-fixture.invalid';
 const routes=createAccountRoutes({pool:{},secret:'a'.repeat(64),sendCode:async()=>{},registrationMode:'public',restrictLogin:false,origins:[origin]});
 const response={headers:new Map(),setHeader(name,value){this.headers.set(name,value)},writeHead(status){this.status=status},end(){}};
 await routes({method:'OPTIONS',headers:{origin,'access-control-request-headers':'x-schoolday-expected-account'}},response,'/v1/rooms/community/join');
 assert.equal(response.status,204);
 assert.equal(response.headers.get('Access-Control-Allow-Origin'),origin);
 assert.match(response.headers.get('Access-Control-Allow-Headers'),/\bX-Schoolday-Expected-Account\b/i);
});
