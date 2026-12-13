import {randomBytes,timingSafeEqual} from 'node:crypto';
const version=/^v2:([0-9a-f]{32}):([0-9a-f]{64})$/;
export function readLoginCodeDigest(value){
 if(typeof value!=='string')return '';
 return version.exec(value)?.[2]??(/^[0-9a-f]{64}$/.test(value)?value:'');
}
// Secret-keyed derivation with a random seed; no plaintext codes or reversible unkeyed encoding in the database.
function codeFor(digest,email,kind,seed){
 return String(Number(BigInt('0x'+digest('otp-resend-v2',email+'\0'+kind+'\0'+seed).slice(0,16))%1000000n)).padStart(6,'0');
}
export function issueLoginCode({digest,id,email,kind,name,nricDigest,previous,now,ttl}){
 let seed=randomBytes(16).toString('hex'),expires=now+ttl,attempts=0;
 const old=version.exec(previous?.code_digest??'');
 if(old&&Number(previous.expires)>now&&Number(previous.attempts)<5&&previous.name===name&&previous.nric_digest===nricDigest){
   const oldCode=codeFor(digest,email,kind,old[1]);
   const expected=Buffer.from(digest('otp',previous.id+':'+oldCode),'hex');
   if(timingSafeEqual(expected,Buffer.from(old[2],'hex'))){
     seed=old[1];expires=Number(previous.expires);attempts=Number(previous.attempts);
   }
 }
 const code=codeFor(digest,email,kind,seed);
 return {code,expires,attempts,stored:'v2:'+seed+':'+digest('otp',id+':'+code)};
}
