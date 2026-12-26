// Exercise the actual Games entry. Every request is handled in memory.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const raw=await readFile('public/return-pass-v1.json','utf8');
const browser=await chromium.launch({executablePath:process.env.SCHOOLDAY_TEST_CHROMIUM,
 args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
 for(const base of ['/','/schoolday/']){
  const {outputFiles}=await build({
   stdin:{contents:`
    import {createRoot} from 'react-dom/client';
    import {LiveTicTacToe} from './src/LiveTicTacToe';
    createRoot(document.body).render(<LiveTicTacToe token="fixture" request={async()=>({games:[],balance:0})}/>);
   `,resolveDir:process.cwd(),loader:'tsx'},
   define:{'import.meta.env.VITE_SCHOOLDAY_OFFLINE_WORLD':'"true"','import.meta.env.VITE_SCHOOLDAY_WORLD_CUTOVER':'"false"','import.meta.env.BASE_URL':JSON.stringify(base)},
   bundle:true,write:false,outfile:'entry.js',jsx:'automatic',minify:true,
  });
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  const origin='https://schoolday.test'+base;
  const errors=[],unexpected=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.context().addCookies([{name:'fixture',value:'private',url:origin}]);
  let response,release;
  await page.route('**/*',async route=>{
   const request=route.request();
   if(request.url()===origin)return route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'});
   if(request.url()!==origin+'return-pass-v1.json'){unexpected.push(request.url());return route.abort()}
   requests.push(await request.allHeaders());
   const payload=response;
   if(payload==='wait')await new Promise(resolve=>{release=resolve});
   return route.fulfill({contentType:'application/json',...payload==='wait'?{body:raw}:payload});
  });
  const tap=name=>page.getByRole('button',{name,exact:true}).tap();
  const ready=text=>page.getByText(text,{exact:true}).waitFor();
  const saved=()=>page.evaluate(()=>localStorage.getItem('schoolday.world.lab.pack.v1'));
  async function open(){
   await page.goto(origin);
   for(const file of outputFiles){
    if(file.path.endsWith('.css'))await page.addStyleTag({content:file.text});
    else await page.addScriptTag({content:file.text});
   }
   await tap('Play Schoolday World offline');
   await page.getByText('Court passing drill',{exact:true}).tap();
  }
  await open();
  await tap('Download drill');
  const previous=await saved();
  assert.ok(previous);
  for(response of [{body:raw+' '},{body:'x'.repeat(1025)},{body:previous},{body:raw,contentType:'text/plain'},
   {status:302,headers:{location:'https://other.test/'}},{status:404}]){
   await tap('Download Return Pass');
   await ready('Return Pass unavailable. Saved drill unchanged.');
   assert.equal(await saved(),previous);
  }
  response='wait';
  const pending=page.waitForRequest(origin+'return-pass-v1.json');
  await tap('Download Return Pass');
  await pending;
  await tap('Cancel download');
  release();
  await ready('Download cancelled.');
  assert.equal(await saved(),previous);
  response={body:raw};
  await tap('Download Return Pass');
  await ready('Return Pass ready.');
  assert.equal(await saved(),raw);
  await page.context().setOffline(true);
  await open();
  await tap('Open drill');
  for(const square of [2,7,6,1])await tap('Square '+square);
  await ready('Drill complete. No rewards.');
  await tap('Remove drill');
  assert.equal(await saved(),null);
  assert.equal(requests.length,8);
  for(const headers of requests)for(const key of ['authorization','cookie','referer'])assert.equal(headers[key],undefined);
  assert.deepEqual(unexpected,[]);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(base,'Games download, rejection, cancellation, privacy, restart and removal passed');
 }
}finally{await browser.close()}
