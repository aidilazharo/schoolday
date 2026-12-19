// Verification building block only. No live consumer, trust pin, or storage policy.
export type QuizIdentity = {
  country:string; educationLevel:string; grade:string; subject:string; language:string;
  quizId:string; version:number;
};
export type QuizCheckpoint = { catalog:string; policyVersion:number; version:number; digest:string };
export type SignedQuizBytes = {manifest:ArrayBuffer; signature:ArrayBuffer; artifact:ArrayBuffer};
type QuizExpiryPolicy = {requireExpiry?:boolean;now?:()=>number};
const positive=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
const digestValue=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const record=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const hex=(data:ArrayBuffer)=>Array.from(new Uint8Array(data), byte=>byte.toString(16).padStart(2,'0')).join('');
const parse=(bytes:ArrayBuffer):unknown=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
const segment=(value:unknown)=>typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(value);

function signatureBytes(value:unknown):ArrayBuffer {
  if(typeof value!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(value)) throw Error('Invalid signature encoding');
  const decoded=atob(value);
  if(decoded.length!==64||btoa(decoded)!==value)throw Error('Invalid signature encoding');
  return Uint8Array.from(decoded,char=>char.charCodeAt(0)).buffer;
}

const fields=['country','educationLevel','grade','subject','language','quizId'] as const;
export function signedQuizCatalog(expected:QuizIdentity):string {
  if(!fields.every(k=>segment(expected[k]))||!positive(expected.version))throw Error('Invalid requested quiz identity');
  return fields.map(k=>expected[k]).join('/');
}
export function assertSignedQuizInputBounds(input:SignedQuizBytes,trustedPublicKeySpki:ArrayBuffer):void {
  if(!trustedPublicKeySpki.byteLength||trustedPublicKeySpki.byteLength>1024||!input.manifest.byteLength||input.manifest.byteLength>2*1024*1024||
     !input.signature.byteLength||input.signature.byteLength>1024||!input.artifact.byteLength||input.artifact.byteLength>2*1024*1024)throw Error('Invalid signed quiz input size');
}
export async function verifySignedQuiz<T extends QuizIdentity>(
  input:SignedQuizBytes,
  trustedPublicKeySpki:ArrayBuffer,
  expected:QuizIdentity,
  validateQuiz:(json:unknown)=>T,
  previous?:QuizCheckpoint,
  cryptoApi:Crypto=globalThis.crypto,
  expiry:QuizExpiryPolicy={},
):Promise<{quiz:T;checkpoint:QuizCheckpoint}> {
  const catalog=signedQuizCatalog(expected);
  const path='/v1/quizzes/'+fields.slice(0,5).map(k=>expected[k]).join('/')+'/v'+expected.version+'.json';
  if(previous&&(previous.catalog!==catalog||!positive(previous.version)||!positive(previous.policyVersion)||!digestValue(previous.digest)))throw Error('Invalid quiz checkpoint');
  assertSignedQuizInputBounds(input,trustedPublicKeySpki);
  // Inputs and expected values are snapshotted before any asynchronous verification.
  const spki=trustedPublicKeySpki.slice(0),manifestBytes=input.manifest.slice(0),sigBytes=input.signature.slice(0),body=input.artifact.slice(0);
  const identity={...expected};
  const checkpoint=previous&&{...previous};
  const requireExpiry=expiry.requireExpiry===true,now=expiry.now??Date.now;
  const envelope=parse(sigBytes);
  const keyId=hex(await cryptoApi.subtle.digest('SHA-256',spki));
  if(!record(envelope)||envelope.algorithm!=='Ed25519'||envelope.keyId!==keyId)throw Error('Untrusted quiz signature');
  const key=await cryptoApi.subtle.importKey('spki',spki,'Ed25519',false,['verify']);
  if(!await cryptoApi.subtle.verify('Ed25519',key,signatureBytes(envelope.signature),manifestBytes))throw Error('Untrusted quiz signature');
  const manifest=parse(manifestBytes);
  if(!record(manifest)||(manifest.schemaVersion!==1&&manifest.schemaVersion!==2)||manifest.signing!=='Ed25519'||!positive(manifest.policyVersion)||!Array.isArray(manifest.entries))throw Error('Invalid signed quiz index');
  // v1 remains interoperable for the builder's existing non-offline fixture.
  // The strict coordinator accepts only v2 with a signed UTC epoch deadline.
  if(manifest.schemaVersion===1&&(requireExpiry||'expiresAt' in manifest))throw Error('Offline quiz requires an authenticated expiry');
  const expiresAt=manifest.expiresAt;
  if(manifest.schemaVersion===2&&(!positive(expiresAt)||expiresAt>8_640_000_000_000_000))throw Error('Invalid signed quiz expiry');
  const entries=manifest.entries.filter(entry=>record(entry)&&entry.path===path);
  const entry:unknown=entries[0];
  if(entries.length!==1||!record(entry)||entry.kind!=='quiz'||entry.version!==identity.version||
     !fields.every(k=>entry[k]===identity[k])||entry.bytes!==body.byteLength||!digestValue(entry.sha256))throw Error('Invalid signed quiz entry');
  if(checkpoint&&(manifest.policyVersion<checkpoint.policyVersion||identity.version<checkpoint.version))throw Error('Signed quiz rollback rejected');
  if(checkpoint&&identity.version===checkpoint.version&&entry.sha256!==checkpoint.digest)throw Error('Signed quiz immutable version changed');
  if(hex(await cryptoApi.subtle.digest('SHA-256',body))!==entry.sha256)throw Error('Signed quiz integrity check failed');
  if(manifest.schemaVersion===2&&typeof expiresAt==='number'){
    const current=now();
    if(!Number.isSafeInteger(current)||current<0)throw Error('Invalid signed quiz clock');
    if(current>=expiresAt)throw Error('Signed quiz expired');
  }
  const quiz=validateQuiz(parse(body));
  if(!record(quiz)||!fields.every(k=>quiz[k]===identity[k])||quiz.version!==identity.version)throw Error('Signed quiz payload identity mismatch');
  return {quiz,checkpoint:{catalog,policyVersion:manifest.policyVersion,version:identity.version,digest:entry.sha256}};
}
