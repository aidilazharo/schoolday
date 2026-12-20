import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {readStagedWorldPackage,stageWorldLabPackages,worldLabLayout} from '../scripts/stage-world-lab.mjs';

const fixture=()=>new Map([
 ['index.html',Buffer.from('<link href="./assets/entry.css"><script src="./assets/entry.js"></script>')],
 ['assets/entry.css',Buffer.from('body{}')],['assets/entry.js',Buffer.from('void 0;')],
]);
async function temporary(t,run){
 const parent=await mkdtemp(join(tmpdir(),'schoolday-world-stage-'));
 t.after(()=>rm(parent,{recursive:true,force:true}));
 await run(join(parent,'stage'));
}

test('stages identical native test assets and identifies both local entry points',async t=>{
 await temporary(t,async stage=>{
  const source=fixture();
  const manifest=await stageWorldLabPackages(stage,source);
  assert.equal(manifest.internalOnly,true);
  for(const platform of ['android','ios']){
   assert.equal(manifest.targets[platform],worldLabLayout[platform]+'/index.html');
   assert.deepEqual(await readStagedWorldPackage(stage,platform),source);
  }
  assert.deepEqual(JSON.parse(await readFile(join(stage,'layout.json'),'utf8')),manifest);
 });
});
test('rejects extra files and unknown platforms without affecting the other staged target',async t=>{
 await temporary(t,async stage=>{
  await stageWorldLabPackages(stage,fixture());
  await writeFile(join(stage,worldLabLayout.ios,'extra.js'),'0;');
  await assert.rejects(readStagedWorldPackage(stage,'ios'),/Unexpected World package files/);
  await assert.rejects(readStagedWorldPackage(stage,'desktop'),/Unknown World package platform/);
  assert.deepEqual(await readStagedWorldPackage(stage,'android'),fixture());
 });
});
test('refuses replacement and preserves existing staged bytes',async t=>{
 await temporary(t,async stage=>{
  await stageWorldLabPackages(stage,fixture());
  const changed=fixture();changed.set('assets/entry.css',Buffer.from('body{color:red}'));
  await assert.rejects(stageWorldLabPackages(stage,changed),{code:'EEXIST'});
  assert.deepEqual(await readStagedWorldPackage(stage,'ios'),fixture());
 });
});
