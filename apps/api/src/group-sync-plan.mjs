import {createHash} from 'node:crypto';

// Reference inventory planner, NOT a network endpoint or authorization layer.
// Only call after device authentication, membership and event-signature validation.
// No real peer data is exchanged by this module.
export const MAX_PAGE=512;
export const MAX_CHUNK=256*1024;
export const MAX_OBJECT=100*1024*1024;
const idPattern=/^[a-zA-Z0-9_-]{1,128}$/;
const digestPattern=/^[a-f0-9]{64}$/;
const kinds=['message','tombstone','thumbnail','photo','voice','video','document'];
const priority={tombstone:0,message:1,thumbnail:2,photo:3,voice:3,document:4,video:5};
const validId=v=>typeof v==='string'&&idPattern.test(v);
const validHash=v=>typeof v==='string'&&digestPattern.test(v);
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const fail=message=>{throw new Error(message)};
function validatePage(page,sessionId){
 if(!Array.isArray(page)||page.length>MAX_PAGE)fail('Invalid inventory page');
 const entries=new Map();
 for(const e of page){
  if(!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).length!==7||
    !['id','sessionId','kind','revision','expiresAt','size','sha256'].every(k=>Object.hasOwn(e,k))||
    !validId(e.id)||e.sessionId!==sessionId||!kinds.includes(e.kind)||
    !integer(e.revision,1,Number.MAX_SAFE_INTEGER)||!integer(e.expiresAt,1,Number.MAX_SAFE_INTEGER)||
    !integer(e.size,1,MAX_OBJECT)||!validHash(e.sha256)||entries.has(e.id))fail('Invalid inventory entry');
  entries.set(e.id,e);
 }
 return entries;
}
const same=(a,b)=>a.kind===b.kind&&a.revision===b.revision&&a.expiresAt===b.expiresAt&&a.size===b.size&&a.sha256===b.sha256;
const order=(a,b)=>priority[a.kind]-priority[b.kind]||(a.id<b.id?-1:a.id>b.id?1:0);
// Compare a bounded, aligned inventory page for ONE group session. Tombstones
// are terminal; a later edit cannot revive a deleted object. Caller retains
// deletion/expiry markers beyond payload retention and verifies all events.
export function planGroupSync({sessionId,local,remote,now,allowMedia=true,allowVideo=true,byteBudget=MAX_OBJECT}){
 if(!validId(sessionId)||!integer(now,1,Number.MAX_SAFE_INTEGER)||
   typeof allowMedia!=='boolean'||typeof allowVideo!=='boolean'||!integer(byteBudget,0,MAX_OBJECT))fail('Invalid sync options');
 const l=validatePage(local,sessionId),r=validatePage(remote,sessionId);
 const requests=[],offers=[],conflicts=[];
 const candidates=new Set([...l.keys(),...r.keys()]);
 function compare(a,b,out){
  if(!a||a.expiresAt<=now)return;
  if(b&&b.kind==='tombstone'&&a.kind!=='tombstone')return;
  if(b&&b.kind==='tombstone'&&a.kind==='tombstone'&&b.revision>=a.revision)return;
  if(!b||a.kind==='tombstone'&&b.kind!=='tombstone'||a.revision>b.revision)out.push(a);
 }
 for(const id of candidates){
  const a=l.get(id),b=r.get(id);
  // A conflicting revision is quarantined rather than arbitrarily overwritten.
  if(a&&b&&a.revision===b.revision&&!same(a,b)){conflicts.push(id);continue}
  if(a&&b&&a.kind!==b.kind&&a.kind!=='tombstone'&&b.kind!=='tombstone'){conflicts.push(id);continue}
  // Expired payloads on either device cannot be recovered by nearby sync.
  // Signed tombstones are still eligible within their own retention window.
  if(a&&b&&((a.kind!=='tombstone'&&a.expiresAt<=now&&b.kind!=='tombstone')||
      (b.kind!=='tombstone'&&b.expiresAt<=now&&a.kind!=='tombstone')))continue;
  compare(b,a,requests);compare(a,b,offers);
 }
 function budget(entries){
  let left=byteBudget;const selected=[],deferred=[];
  for(const e of entries.sort(order)){
   if((!allowMedia&&!['message','tombstone'].includes(e.kind))||(!allowVideo&&e.kind==='video')||e.size>left){deferred.push(e.id);continue}
   selected.push(e.id);left-=e.size;
  }
  return {ids:selected,deferred,bytes:byteBudget-left};
 }
 return {request:budget(requests),offer:budget(offers),conflicts:conflicts.sort()};
}
// Verify a bounded ciphertext chunk against a trusted signed manifest's hash.
// The full object hash and event signature MUST also be checked before storage.
export function verifyCiphertextChunk(bytes,expectedHash,expectedSize){
 return bytes instanceof Uint8Array&&integer(expectedSize,1,MAX_CHUNK)&&bytes.byteLength===expectedSize&&
   validHash(expectedHash)&&createHash('sha256').update(bytes).digest('hex')===expectedHash;
}
