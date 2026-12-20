import {readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
async function walk(dir){const entries=await readdir(join('dist',dir),{withFileTypes:true});return (await Promise.all(entries.map(e=>e.isDirectory()?walk(dir+'/'+e.name):dir+'/'+e.name))).flat()}
// Derive install icons from the bundled original Schoolday PNG, without network access.
const {readFile:readIcon}=await import('node:fs/promises');
const {PNG}=await import('pngjs');
const source=PNG.sync.read(await readIcon('dist/assets/schoolday-notification.png'));
for(const size of [192,512]){
 const icon=new PNG({width:size,height:size});
 // Preserve aspect ratio on an opaque black background.
 const scale=Math.min(size/source.width,size/source.height);
 const w=Math.max(1,Math.round(source.width*scale)),h=Math.max(1,Math.round(source.height*scale));
 const left=Math.floor((size-w)/2),top=Math.floor((size-h)/2);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const d=(y*size+x)*4;
  icon.data[d]=icon.data[d+1]=icon.data[d+2]=0;icon.data[d+3]=255;
  if(x<left||x>=left+w||y<top||y>=top+h)continue;
  const sx=Math.min(source.width-1,Math.floor((x-left)*source.width/w)),sy=Math.min(source.height-1,Math.floor((y-top)*source.height/h));
  const s=(sy*source.width+sx)*4,a=source.data[s+3]/255;
  for(let ch=0;ch<3;ch++)icon.data[d+ch]=Math.round(source.data[s+ch]*a);
 }
 await writeFile('dist/assets/pwa-icon-'+size+'.png',PNG.sync.write(icon));
}
const assets=(await walk('assets')).sort();
if(!assets.includes('assets/schoolday-notification.png'))throw Error('Missing Schoolday notification fallback asset');
await writeFile('dist/precache.json',JSON.stringify(assets));
console.log('Offline shell manifest:',assets.length,'assets');

// Identify the shell by its actual contents, including build-specific release flags.
const {readFile}=await import('node:fs/promises');
const {createHash}=await import('node:crypto');
const hash=createHash('sha256');
for(const path of ['index.html','manifest.webmanifest','schoolday-icon.svg','precache.json','sw.js',...assets])hash.update(await readFile(join('dist',path)));
const worker=await readFile('dist/sw.js','utf8');
const digest=async path=>createHash('sha256').update(await readFile(join('dist',path))).digest('hex');
await writeFile('dist/sw.js',worker
 .replace('schoolday-shell-vdev','schoolday-shell-'+hash.digest('hex').slice(0,20))
 .replace('schoolday-offline-manifest-sha256',await digest('precache.json'))
 .replace('schoolday-offline-index-sha256',await digest('index.html')));
