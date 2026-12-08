// The same key parser is used by the build CLI and production runtime.
import {createPrivateKey} from 'node:crypto';
export function contentSigningKey(value){
  if(value===undefined||value===null||value==='')return null;
  const normalized=typeof value==='string'?value.replace(/\\r\\n/g,'\n').replace(/\\n/g,'\n').trim():value;
  if(!normalized)return null;
  const key=createPrivateKey(normalized);
  if(key.asymmetricKeyType!=='ed25519')throw Error('Expected Ed25519 key');
  return key;
}
