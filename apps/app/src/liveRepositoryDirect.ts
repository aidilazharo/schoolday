import {prepareLiveStoreDirect} from './liveStoreDirect';
import {readInstitutionCache,writeInstitutionCache} from './institutionCacheDirect';
import {queueEncryptedMessage,pendingEncryptedMessages,removeEncryptedMessage} from './encryptedOutboxDirect';
import type {Request} from './liveRepositoryProtocol';
// Fixed, typed operations only; no arbitrary SQL, schema changes or account bypass.
export async function dispatch(request:Request):Promise<unknown>{
 switch(request.op){
  case 'prepare':return prepareLiveStoreDirect();
  case 'readCatalogue':return readInstitutionCache(...request.args);
  case 'writeCatalogue':return writeInstitutionCache(...request.args);
  case 'queueMessage':return queueEncryptedMessage(...request.args);
  case 'pendingMessages':return pendingEncryptedMessages(...request.args);
  case 'removeMessage':return removeEncryptedMessage(...request.args);
  default:throw Error('Unsupported local repository operation');
 }
}
