import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assertStandaloneWorldPackage,writeStandaloneWorldPackage} from '../scripts/build-world-package.mjs';

const content=(value:string)=>Buffer.from(value);
function packageFiles(html='<link href="./assets/entry.css"><script src="./assets/entry.js"></script>'){
 return new Map([['index.html',content(html)],['assets/entry.css',content('body{}')],['assets/entry.js',content('0;')]]);
}

test('accepts the three standalone World assets',()=>{
 assert.doesNotThrow(()=>assertStandaloneWorldPackage(packageFiles()));
});
test('rejects missing, empty, extra and absolute-path World assets',()=>{
 const missing=packageFiles();missing.delete('assets/entry.css');
 assert.throws(()=>assertStandaloneWorldPackage(missing),/Unexpected World package files/);
 const empty=packageFiles();empty.set('assets/entry.js',content(''));
 assert.throws(()=>assertStandaloneWorldPackage(empty),/Empty World package file/);
 for(const path of ['extra.js','assets/entry.js.map','../entry.js']){
  const extra=packageFiles();extra.set(path,content('0;'));
  assert.throws(()=>assertStandaloneWorldPackage(extra),/Unexpected World package files/);
 }
 const absolute=packageFiles('<link href="/assets/entry.css"><script src="/assets/entry.js"></script>');
 assert.throws(()=>assertStandaloneWorldPackage(absolute),/must reference/);
});
test('exports exact bytes and refuses to overwrite a previous package',async()=>{
 const parent=await mkdtemp(join(tmpdir(),'schoolday-world-test-'));
 try{
  const path=join(parent,'package');
  const files=packageFiles();
  await writeStandaloneWorldPackage(path,files);
  for(const [name,bytes] of files)assert.deepEqual(await readFile(join(path,name)),bytes);
  await assert.rejects(writeStandaloneWorldPackage(path,packageFiles()),{code:'EEXIST'});
  assert.deepEqual(await readFile(join(path,'assets/entry.js')),files.get('assets/entry.js'));
 }finally{await rm(parent,{recursive:true,force:true});}
});
