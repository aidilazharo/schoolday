import {commitQuizCandidate,readQuizCandidate} from './signedQuizCheckpointStore';
import {assertSignedQuizInputBounds,signedQuizCatalog,verifySignedQuiz,type QuizIdentity,type SignedQuizBytes} from './signedQuizVerification';

type QuizStore={db:IDBDatabase;storeName:string};
type QuizReader<T extends QuizIdentity>={pin:ArrayBuffer;validateQuiz:(json:unknown)=>T;now?:()=>number};

// This coordinator has no network client, trust pin, or selected database of
// its own. Callers must supply an independently trusted pin and validator.
export async function saveVerifiedOfflineQuiz<T extends QuizIdentity>(
 location:QuizStore, reader:QuizReader<T>, expected:QuizIdentity, input:SignedQuizBytes,
){
 const {db,storeName}=location;
 const {validateQuiz,now}=reader;
 const identity={...expected};
 const catalog=signedQuizCatalog(identity);
 assertSignedQuizInputBounds(input,reader.pin);
 const pin=reader.pin.slice(0);
 const evidence={manifest:input.manifest.slice(0),signature:input.signature.slice(0),artifact:input.artifact.slice(0)};
 const previous=(await readQuizCandidate(db,storeName,catalog))?.checkpoint??null;
 const verified=await verifySignedQuiz(evidence,pin,identity,validateQuiz,previous??undefined,undefined,{requireExpiry:true,now});
 const result=await commitQuizCandidate(db,storeName,previous,{checkpoint:verified.checkpoint,evidence});
 return result==='committed'?{status:'committed' as const,quiz:verified.quiz}:{status:'stale' as const};
}

export async function readVerifiedOfflineQuiz<T extends QuizIdentity>(
 location:QuizStore, reader:QuizReader<T>, expected:QuizIdentity,
):Promise<T|null>{
 const {db,storeName}=location;
 const {validateQuiz,now}=reader;
 const identity={...expected};
 if(!reader.pin.byteLength||reader.pin.byteLength>1024)throw Error('Invalid offline quiz trust pin size');
 const pin=reader.pin.slice(0);
 const stored=await readQuizCandidate(db,storeName,signedQuizCatalog(identity));
 if(!stored||stored.checkpoint.version!==identity.version)return null;
 const verified=await verifySignedQuiz(stored.evidence,pin,identity,validateQuiz,stored.checkpoint,undefined,{requireExpiry:true,now});
 if(verified.checkpoint.policyVersion!==stored.checkpoint.policyVersion||
    verified.checkpoint.digest!==stored.checkpoint.digest)throw Error('Offline quiz checkpoint does not match the verified download');
 return verified.quiz;
}
