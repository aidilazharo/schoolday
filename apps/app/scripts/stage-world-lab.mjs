// Internal native integration handoff only. Does not modify either app project.
import {mkdir,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {assertStandaloneWorldPackage,buildStandaloneWorldPackage,writeStandaloneWorldPackage} from './build-world-package.mjs';

export const worldLabLayout=Object.freeze({
 android:'android/assets/schoolday-world',
 ios:'ios/resources/schoolday-world',
});

export async function readStagedWorldPackage(stage,platform){
 if(!Object.hasOwn(worldLabLayout,platform))throw new Error('Unknown World package platform');
 const root=join(stage,worldLabLayout[platform]);
 const files=new Map();
 async function collect(dir,prefix=''){
  for(const entry of await readdir(dir,{withFileTypes:true})){
   const key=prefix+entry.name;
   const path=join(dir,entry.name);
   if(entry.isDirectory()&&key==='assets')await collect(path,key+'/');
   else if(entry.isFile())files.set(key,await readFile(path));
   else throw new Error('Unexpected staged World package entry: '+key);
  }
 }
 await collect(root);
 assertStandaloneWorldPackage(files);
 return files;
}

export async function stageWorldLabPackages(output,files){
 assertStandaloneWorldPackage(files);
 const root=resolve(output);
 // Never overwrite or delete a pre-existing caller directory.
 await mkdir(root);
 try{
  for(const path of Object.values(worldLabLayout)){
   await mkdir(dirname(join(root,path)),{recursive:true});
   await writeStandaloneWorldPackage(join(root,path),files);
  }
  const android=await readStagedWorldPackage(root,'android');
  const ios=await readStagedWorldPackage(root,'ios');
  assert.deepEqual(android,ios,'The staged Android and iOS World assets must be byte-identical');
  const manifest={
   version:1,internalOnly:true,
   targets:Object.fromEntries(Object.entries(worldLabLayout).map(([platform,path])=>[platform,path+'/index.html'])),
  };
  await writeFile(join(root,'layout.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return manifest;
 }catch(error){
  await rm(root,{recursive:true,force:true});
  throw error;
 }
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 if(process.argv.length!==3)throw new Error('Usage: node scripts/stage-world-lab.mjs NEW_OUTPUT_DIRECTORY');
 const result=await stageWorldLabPackages(process.argv[2],await buildStandaloneWorldPackage());
 console.log(JSON.stringify(result,null,2));
}
