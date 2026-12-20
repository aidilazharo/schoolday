// Internal-only Schoolday World package. This is not a release build.
import assert from 'node:assert/strict';
import {mkdir,readFile,rmdir,unlink,writeFile} from 'node:fs/promises';
import {join,relative,resolve,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const expected=['assets/entry.css','assets/entry.js','index.html'];

export function assertStandaloneWorldPackage(files){
 assert.deepEqual([...files.keys()].sort(),expected,'Unexpected World package files');
 for(const path of expected)assert.ok(files.get(path)?.byteLength,'Empty World package file: '+path);
 const html=Buffer.from(files.get('index.html')).toString('utf8');
 for(const ref of ['href="./assets/entry.css"','src="./assets/entry.js"']){
  assert.ok(html.includes(ref),'World package must reference '+ref);
 }
}

export async function buildStandaloneWorldPackage({format='esm'}={}){
 assert.ok(['esm','iife'].includes(format),'Choose an ESM or IIFE World package');
 const fixture=fileURLToPath(new URL('./fixtures/world-package/',import.meta.url));
 const {build}=await import('esbuild');
 const outDir=resolve(fixture,'__virtual_package');
 const {outputFiles}=await build({entryPoints:[join(fixture,'entry.tsx')],
  outfile:join(outDir,'assets/entry.js'),write:false,bundle:true,format,jsx:'automatic',minify:true});
 const files=new Map(outputFiles.map(f=>[relative(outDir,f.path).split(sep).join('/'),f.contents]));
 files.set('index.html',await readFile(join(fixture,'index.html')));
 assertStandaloneWorldPackage(files);
 return files;
}

export async function writeStandaloneWorldPackage(outDir,files){
 assertStandaloneWorldPackage(files);
 await mkdir(outDir);
 const written=[];
 const assets=join(outDir,'assets');
 try{
  await mkdir(assets);
  for(const [path,data] of files){
   const target=join(outDir,path);
   await writeFile(target,data,{flag:'wx'});
   written.push(target);
  }
 }catch(error){
  for(const target of written)await unlink(target).catch(()=>{});
  await rmdir(assets).catch(()=>{});
  await rmdir(outDir).catch(()=>{});
  throw error;
 }
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 if(process.argv.length!==3)throw new Error('Usage: node scripts/build-world-package.mjs NEW_OUTPUT_DIRECTORY');
 const outDir=resolve(process.argv[2]);
 await writeStandaloneWorldPackage(outDir,await buildStandaloneWorldPackage());
 console.log('Built internal World package at '+outDir);
}
