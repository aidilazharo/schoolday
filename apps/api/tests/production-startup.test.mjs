import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {generateKeyPairSync} from 'node:crypto';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const root=fileURLToPath(new URL('../',import.meta.url));
for(const deadline of [undefined,String(Date.now()+3600000)])
test('production startup signs content with '+(deadline?'configured expiry':'legacy manifest')+' and survives missing optional directory',async t=>{
  const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');
  const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const {privateKey}=generateKeyPairSync('ed25519');
  const env={PATH:process.env.PATH,HOME:process.env.HOME, SCHOOLDAY_ENV:'production',
    SCHOOLDAY_AUTH_ENABLED:'false',HOST:'127.0.0.1',PORT:String(port),
    SCHOOLDAY_MANIFEST_EXPIRES_AT_MS:deadline,
    CONTENT_SIGNING_KEY_PEM:privateKey.export({type:'pkcs8',format:'pem'}).replace(/\n/g,'\\n'),
    SCHOOLDAY_INSTITUTION_DIRECTORY_PATH:'/missing-private-directory/secret.json'};
  const child=spawn(process.execPath,['src/server.mjs'],{cwd:root,env,stdio:['ignore','pipe','pipe']});
  const exited=once(child,'exit');let output='';
  child.stdout.on('data',b=>{output+=b.toString()});child.stderr.on('data',b=>{output+=b.toString()});
  t.after(async()=>{if(child.exitCode===null){child.kill('SIGTERM');await exited}});
  const url='http://127.0.0.1:'+port;
  let health;
  for(let i=0;i<80;i++){
    if(child.exitCode!==null)break;
    try{health=await (await fetch(url+'/health',{signal:AbortSignal.timeout(500)})).json();break}catch{await delay(100)}
  }
  assert.equal(health?.mode,'production',output);
  assert.equal(health.capabilities.publicQuizDownloads,true);
  assert.equal(health.capabilities.accountAuthentication,false);
  assert.equal((await fetch(url+'/v1/manifest.sig.json')).status,200);
  assert.equal((await (await fetch(url+'/v1/institutions/MY')).json()).coverage,'featured-only');
  const manifest=await (await fetch(url+'/v1/manifest.json')).json();
  assert.equal(manifest.schemaVersion,deadline?2:1);
  assert.equal(manifest.expiresAt,deadline?Number(deadline):undefined);
  assert.match(output,/\[institution-directory\]/);
  assert.ok(!output.includes('secret.json'));
});
