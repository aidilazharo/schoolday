import {readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
async function walk(dir){const entries=await readdir(join('dist',dir),{withFileTypes:true});return (await Promise.all(entries.map(e=>e.isDirectory()?walk(dir+'/'+e.name):dir+'/'+e.name))).flat()}
const assets=(await walk('assets')).sort();
if(!assets.includes('assets/schoolday-notification.png'))throw Error('Missing Schoolday notification fallback asset');
await writeFile('dist/precache.json',JSON.stringify(assets));
console.log('Offline shell manifest:',assets.length,'assets');

// Identify the shell by its actual contents, including build-specific release flags.
const {readFile}=await import('node:fs/promises');
const {createHash}=await import('node:crypto');
const hash=createHash('sha256');
for(const path of ['index.html',...assets])hash.update(await readFile(join('dist',path)));
const worker=await readFile('dist/sw.js','utf8');
await writeFile('dist/sw.js',worker.replace('schoolday-shell-vdev','schoolday-shell-'+hash.digest('hex').slice(0,20)));
