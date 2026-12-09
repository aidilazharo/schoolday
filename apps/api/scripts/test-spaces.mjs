import {randomUUID,randomBytes} from 'node:crypto';
import {spacesConfig,createSpaces} from '../src/spaces.mjs';
if(process.env.SCHOOLDAY_ALLOW_STORAGE_SMOKE!=='yes'){
  console.error('Storage smoke test requires explicit approval.');process.exit(1);
}
let spaces,key;
try{
  spaces=createSpaces(spacesConfig(process.env));
  key='schoolday/smoke/'+randomUUID();
  const expected=randomBytes(32);
  await spaces.probe();
  await spaces.put(key,expected);
  const meta=await spaces.head(key);
  if(meta.size!==expected.length||!(await spaces.getSmall(key)).equals(expected))throw Error('Object mismatch');
  await spaces.remove(key);key=null;
  console.log('Spaces private upload, download and delete smoke test passed.');
}catch{
  console.error('Spaces smoke test failed; check bucket, runtime secrets, restricted key permissions and HTTPS connectivity.');
  process.exitCode=1;
}finally{
  if(key&&spaces){try{await spaces.remove(key)}catch{console.error('Smoke object cleanup failed; inspect schoolday/smoke/ prefix.');process.exitCode=1}}
  spaces?.close();
}
