// Build a test-only World package and serve the exact same bytes under two
// synthetic native asset prefixes. Requires Playwright and Chromium.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,readdir,readFile,rm,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {build} from 'esbuild';

const root=fileURLToPath(new URL('./fixtures/world-package/',import.meta.url));
const outDir=await mkdtemp(join(tmpdir(),'schoolday-world-package-'));
const prefixes=['/android-assets/world/','/ios-resources/test/world/'];
const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8'};
let server,browser;
try{
 await build({entryPoints:[join(root,'entry.tsx')],outfile:join(outDir,'assets/entry.js'),
  bundle:true,format:'esm',jsx:'automatic',minify:true});
 await writeFile(join(outDir,'index.html'),await readFile(join(root,'index.html')));
 const files=new Map();
 for(const relative of (await readdir(outDir,{recursive:true})).sort()){
  if(relative==='assets')continue;
  assert.match(relative,/^(?:index\.html|assets\/[A-Za-z0-9_.-]+\.(?:js|css))$/,'Only standalone WebGL application assets are expected');
  files.set(relative,await readFile(join(outDir,relative)));
 }
 const html=files.get('index.html').toString('utf8');
 for(const extension of ['js','css']){
  const asset=[...files.keys()].find(path=>html.includes('"./'+path+'"')&&path.endsWith('.'+extension));
  assert.ok(asset,'Entry must reference a packaged relative '+extension+' file');
 }
 server=createServer((req,res)=>{
  const url=req.url??'';
  const prefix=prefixes.find(value=>url.startsWith(value));
  const path=prefix?url.slice(prefix.length)||'index.html':'';
  if(req.method!=='GET'||!files.has(path)){res.writeHead(404).end();return}
  res.writeHead(200,{'content-type':mime[path.split('.').at(-1)]}).end(files.get(path));
 });
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({
  executablePath:process.env.SCHOOLDAY_TEST_CHROMIUM,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
 });
 for(const prefix of prefixes){
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1100,height:1000}});
  const outbound=[],missing=[];
  await context.route('**/*',route=>{
   if(route.request().url().startsWith(origin+prefix))return route.continue();
   outbound.push(route.request().url());return route.abort();
  });
  try{
   const page=await context.newPage();
   page.on('response',response=>{if(!response.ok())missing.push(response.status())});
   await page.goto(origin+prefix);
   await page.getByText(/^WebGL [12]$/).waitFor();
   await page.getByRole('button',{name:'Practice obstacle course'}).click();
   await page.getByText('Checkpoints: 0 / 3.',{exact:true}).waitFor();
   assert.ok(await page.getByRole('group',{name:'World movement controls'}).isVisible());
   assert.deepEqual(outbound,[],'World must not load remote or absolute-path assets');
   assert.deepEqual(missing,[],'All required package assets must respond');
  }finally{await context.close()}
 }
 console.log('Standalone World WebGL package passed both synthetic native asset prefixes.');
}finally{
 await browser?.close();
 if(server?.listening)await new Promise(resolve=>server.close(resolve));
 await rm(outDir,{recursive:true,force:true});
}
