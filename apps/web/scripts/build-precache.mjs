import {readdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
async function walk(dir){const entries=await readdir(join('dist',dir),{withFileTypes:true});return (await Promise.all(entries.map(e=>e.isDirectory()?walk(dir+'/'+e.name):dir+'/'+e.name))).flat()}
const assets=(await walk('assets')).sort();
await writeFile('dist/precache.json',JSON.stringify(assets));
console.log('Offline shell manifest:',assets.length,'assets');
