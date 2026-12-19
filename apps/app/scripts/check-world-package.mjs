// Build a test-only World package and serve the exact same bytes under two
// synthetic native asset prefixes. Requires Playwright and Chromium.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {buildStandaloneWorldPackage} from './build-world-package.mjs';

const prefixes=['/android-assets/world/','/ios-resources/test/world/'];
const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8'};
let server,browser;
try{
 const files=await buildStandaloneWorldPackage();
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
}
