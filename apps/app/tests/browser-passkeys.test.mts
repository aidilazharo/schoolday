import assert from 'node:assert/strict';
import {test} from 'node:test';
import {browserPasskeysSupported,createBrowserPasskey,getBrowserPasskey,type BrowserPasskeyEnvironment} from '../src/browserPasskeys.ts';

const challenge='Y29tcGF0aWJpbGl0eS1maXh0dXJl';
const rpId='localhost';
const registration:PublicKeyCredentialCreationOptionsJSON={
 challenge,rp:{name:'Synthetic Schoolday fixture',id:rpId},
 user:{id:'ZnR1cmU',name:'fixture@example.invalid',displayName:'Synthetic user'},
 pubKeyCredParams:[{type:'public-key',alg:-7}],authenticatorSelection:{residentKey:'required',userVerification:'required'},
};
const request:PublicKeyCredentialRequestOptionsJSON={challenge,rpId,userVerification:'required'};
const parsedCreation:PublicKeyCredentialCreationOptions={
 rp:registration.rp,challenge:new Uint8Array([1]),user:{...registration.user,id:new Uint8Array([2])},
 pubKeyCredParams:[{type:'public-key',alg:-7}],authenticatorSelection:{residentKey:'required',userVerification:'required'},
};
const parsedRequest:PublicKeyCredentialRequestOptions={rpId,userVerification:'required',challenge:new Uint8Array([1])};
const sample={id:'fixture-opaque-id',type:'public-key'} as PublicKeyCredentialJSON;
const result={id:'fixture-opaque-id',type:'public-key',toJSON:()=>sample} as PublicKeyCredential;

function fixture(){
 const calls:{kind:string;data:unknown}[]=[];
 const environment:BrowserPasskeyEnvironment={
  isSecureContext:true,
  publicKeyCredential:{
   prototype:{toJSON:()=>sample},
   parseCreationOptionsFromJSON(value){calls.push({kind:'creation-options',data:value});return parsedCreation},
   parseRequestOptionsFromJSON(value){calls.push({kind:'request-options',data:value});return parsedRequest},
  },
  credentials:{
   async create(value){calls.push({kind:'create',data:value});return result},
   async get(value){calls.push({kind:'get',data:value});return result},
  },
 };
 return {environment,calls};
}

test('uses platform options and serialization without changing RP or verification requirements',async()=>{
 const {environment,calls}=fixture();
 const signal=new AbortController().signal;
 assert.equal(browserPasskeysSupported(environment),true);
 assert.deepEqual(await createBrowserPasskey(registration,signal,environment),{verified:false,response:sample});
 assert.deepEqual(await getBrowserPasskey(request,signal,environment),{verified:false,response:sample});
 assert.deepEqual(calls,[
  {kind:'creation-options',data:registration},{kind:'create',data:{publicKey:parsedCreation,signal}},
  {kind:'request-options',data:request},{kind:'get',data:{publicKey:parsedRequest,signal}},
 ]);
});

test('an insecure or unsupported environment never starts a ceremony',async()=>{
 for(const update of [{isSecureContext:false},{credentials:undefined},{publicKeyCredential:undefined}]){
  const {environment,calls}=fixture();
  const unavailable={...environment,...update};
  assert.equal(browserPasskeysSupported(unavailable),false);
  await assert.rejects(createBrowserPasskey(registration,undefined,unavailable),{name:'NotSupportedError'});
  assert.deepEqual(calls,[]);
 }
});

test('explicit cancellation does not expose a late response',async()=>{
 const {environment,calls}=fixture();
 const control=new AbortController();
 control.abort();
 await assert.rejects(getBrowserPasskey(request,control.signal,environment),{name:'AbortError'});
 assert.deepEqual(calls,[]);

 const pending=fixture();
 const later=new AbortController();
 let finish!:(value:Credential)=>void;
 pending.environment.credentials!.get=()=>new Promise(resolve=>{finish=resolve});
 const operation=getBrowserPasskey(request,later.signal,pending.environment);
 later.abort();
 finish(result);
 await assert.rejects(operation,{name:'AbortError'});
});

test('a declined or empty browser response never becomes a verified sign-in',async()=>{
 const {environment}=fixture();
 environment.credentials!.get=async()=>null;
 await assert.rejects(getBrowserPasskey(request,undefined,environment),{name:'NotAllowedError'});
 environment.credentials!.get=async()=>{throw new DOMException('Synthetic browser refusal','NotAllowedError')};
 await assert.rejects(getBrowserPasskey(request,undefined,environment),{name:'NotAllowedError'});
});
