import {randomBytes,timingSafeEqual} from 'node:crypto';
const version=/^v2:([0-9a-f]{32}):([0-9a-f]{64})$/;
const promoted=/^v3:register:([0-9a-f]{32}):([0-9a-f]{64})$/;
const demo=/^v4:demo:([0-9a-f]{64})$/;
export const DEMO_USER_ID='d38a90b1-12a4-4e88-9a20-000000000001';
export const DEMO_EMAIL='demo@schoolday.my';
export function readLoginCodeDigest(value){
 if(typeof value!=='string')return '';
 return demo.exec(value)?.[1]??(version.exec(value)??promoted.exec(value))?.[2]??(/^[0-9a-f]{64}$/.test(value)?value:'');
}
// Secret-keyed derivation with a random seed; no plaintext codes or reversible unkeyed encoding in the database.
function codeFor(digest,email,kind,seed){
 return String(Number(BigInt('0x'+digest('otp-resend-v2',email+'\0'+kind+'\0'+seed).slice(0,16))%1000000n)).padStart(6,'0');
}
export function issueLoginCode({digest,id,email,kind,name,nricDigest,previous,now,ttl}){
 let seed=randomBytes(16).toString('hex'),expires=now+ttl,attempts=0;
 const oldPromoted=kind==='login'?promoted.exec(previous?.code_digest??''):null;
 const old=version.exec(previous?.code_digest??'')??oldPromoted;
 let derivationKind=kind;
 if(old&&Number(previous.expires)>now&&Number(previous.attempts)<5&&previous.name===name&&previous.nric_digest===nricDigest){
   const oldKind=oldPromoted?'register':kind;
   const oldCode=codeFor(digest,email,oldKind,old[1]);
   const expected=Buffer.from(digest('otp',previous.id+':'+oldCode),'hex');
   if(timingSafeEqual(expected,Buffer.from(old[2],'hex'))){
     seed=old[1];expires=Number(previous.expires);attempts=Number(previous.attempts);derivationKind=oldKind;
   }
 }
 const code=codeFor(digest,email,derivationKind,seed);
 const prefix=kind==='login'&&derivationKind==='register'?'v3:register:':'v2:';
 return {code,expires,attempts,stored:prefix+seed+':'+digest('otp',id+':'+code)};
}

// Promote a verified registration code to login without keeping its registration request ID.
// Legacy unseeded codes cannot be safely reissued and are not promoted.
export function promoteRegistrationCode({digest,previous,id,code}){
 const old=version.exec(previous.code_digest??'');
 if(previous.kind!=='register'||!old||codeFor(digest,previous.email,'register',old[1])!==code)return null;
 return 'v3:register:'+old[1]+':'+digest('otp',id+':'+code);
}

 // A fixed review credential is deliberately opt-in and must never be enabled
 // on a deployment containing real user data. Bind to the seeded identity, not just email.
export function configuredDemoCode({email,kind,userId,env=process.env}){
 const code=env.SCHOOLDAY_DEMO_LOGIN_CODE;
 return env.SCHOOLDAY_DEMO_LOGIN_ENABLED==='true'&&env.SCHOOLDAY_DEMO_ISOLATED_ENVIRONMENT==='true'&&
   email===DEMO_EMAIL&&kind==='login'&&userId===DEMO_USER_ID&&typeof code==='string'&&/^\d{6}$/.test(code)?code:null;
}
export function isDemoChallenge(value){return typeof value==='string'&&demo.test(value)}
export function issueDemoLoginCode({digest,id,email,kind,userId,previous,now,ttl,env=process.env}){
 const code=configuredDemoCode({email,kind,userId,env});
 if(!code)return null;
 // Resends preserve the original expiry and failed attempts, including a locked challenge.
 const active=previous&&Number(previous.expires)>now&&isDemoChallenge(previous.code_digest)&&
   readLoginCodeDigest(previous.code_digest)===digest('otp',previous.id+':'+code);
 return {code,expires:active?Number(previous.expires):now+ttl,attempts:active?Number(previous.attempts):0,
   stored:'v4:demo:'+digest('otp',id+':'+code),demo:true};
}
