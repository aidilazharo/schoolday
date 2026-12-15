// Derive the release label from the actual checked-out commit whenever full history exists.
import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {writeFileSync,readFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
// The app must build offline from its own source directory. When the API source
// is present, reject catalogue drift instead of silently using stale data.
for(const name of ['malaysia-institutions.json','malaysia-mrsm.json']){
 const local=new URL('../src/data/'+name,import.meta.url);
 const canonical=new URL('../../api/src/'+name,import.meta.url);
 if(existsSync(canonical))assert.deepEqual(readFileSync(local),readFileSync(canonical),'Institution catalogue drift: copy '+name+' from apps/api/src into apps/app/src/data');
}
const base='d99a6aafc6a71a00fee199893964148ea863985c';
const cwd=fileURLToPath(new URL('..',import.meta.url));
function git(...args){try{return execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:5000}).trim()}catch{return ''}}
const env={...process.env};
const head=git('rev-parse','HEAD');
const source=env.VITE_SCHOOLDAY_SOURCE_COMMIT||head;
if(/^[a-f0-9]{40}$/.test(head)&&(!source||source===head)&&git('rev-parse','--is-shallow-repository')==='false'){
 const chain=git('rev-list','--first-parent',head).split('\n');
 const distance=chain.indexOf(base);
 if(distance>0){
  env.VITE_SCHOOLDAY_VERSION='0.0.'+distance;
  env.VITE_SCHOOLDAY_SOURCE_COMMIT=head;
  env.VITE_SCHOOLDAY_VERSION_COMMIT=head;
 }
}
if(env.VITE_SCHOOLDAY_SOURCE_COMMIT&&env.VITE_SCHOOLDAY_SOURCE_COMMIT!==env.VITE_SCHOOLDAY_VERSION_COMMIT){
 console.log('Schoolday build: commit-bound release number unavailable; display actual commit until reconciled.');
}else{
 console.log('Schoolday build release: '+(/^[0-9]+\.[0-9]+\.[0-9]+$/.test(env.VITE_SCHOOLDAY_VERSION||'')?env.VITE_SCHOOLDAY_VERSION:'local default'));
}
// Freeze the notes into the JS bundle, not a mutable online changelog.
try{env.VITE_SCHOOLDAY_RELEASE_NOTES=execFileSync('bash',[fileURLToPath(new URL('../../../scripts/release-notes.sh',import.meta.url)),'web'],{cwd,encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:10000}).trim()}catch{env.VITE_SCHOOLDAY_RELEASE_NOTES=''}
const vite=fileURLToPath(new URL('../node_modules/vite/bin/vite.js',import.meta.url));
const result=spawnSync(process.execPath,[vite,'build',...process.argv.slice(2)],{cwd,env,stdio:'inherit'});
if(result.status===0){
 const release=env.VITE_SCHOOLDAY_VERSION||'';
 const commit=env.VITE_SCHOOLDAY_SOURCE_COMMIT||'';
 const verified=/^0\.0\.[1-9]\d*$/.test(release)&&/^[a-f0-9]{40}$/.test(commit)&&commit===env.VITE_SCHOOLDAY_VERSION_COMMIT;
 // The manifest travels with the deployed bundle, not the latest GitHub source.
 writeFileSync(new URL('../dist/release.json',import.meta.url),JSON.stringify(verified?{version:release,commit}:{version:null,commit:null})+'\n');
}
process.exitCode=result.status??1;
