// Internal file-origin smoke test. This is Chromium, not a WKWebView device test.
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {buildStandaloneWorldPackage} from './build-world-package.mjs';
import {writeWorldIOSDocument} from './build-world-ios-document.mjs';

const dir=await mkdtemp(join(tmpdir(),'schoolday-ios-doc-browser-'));
const file=join(dir,'world.html');
let browser;
try{
 await writeWorldIOSDocument(file,await buildStandaloneWorldPackage({format:'iife'}));
 const url=pathToFileURL(file).href;
 browser=await chromium.launch({executablePath:process.env.SCHOOLDAY_TEST_CHROMIUM,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const context=await browser.newContext({hasTouch:true,isMobile:true,offline:true,
  serviceWorkers:'block',viewport:{width:390,height:844}});
 const outbound=[];
 await context.route(/^https?:\/\//,route=>{outbound.push(route.request().url());return route.abort()});
 const page=await context.newPage();
 page.setDefaultTimeout(15_000);
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(url);
 const engine=page.getByText(/^WebGL [12]$/);
 await engine.waitFor();
 await page.getByText('Court passing drill',{exact:true}).tap();
 await page.getByRole('button',{name:'Install Return Pass'}).tap();
 await page.getByText('Pass 1 of 4. Choose square 2.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Remove drill'}).tap();
 await page.getByText('Court passing drill',{exact:true}).tap();
 await page.getByRole('button',{name:'Practice obstacle course'}).tap();
 const movement=page.getByRole('group',{name:'World movement controls'});
 for(const [direction,repeats] of [['right',7],['left',2],['up',6]]){
  const button=movement.getByRole('button',{name:direction,exact:true});
  for(let i=0;i<repeats;i++)await button.tap();
 }
 const checkpoint=page.getByText('Checkpoints: 1 / 3.',{exact:true});
 await checkpoint.waitFor();
 await page.getByRole('button',{name:'Save checkpoint'}).tap();
 await page.getByText('Checkpoint saved for this session.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Back to collection quest'}).tap();
 await page.getByRole('button',{name:'Resume saved checkpoint'}).tap();
 await checkpoint.waitFor();
 await page.getByText('Saved checkpoint resumed.',{exact:true}).waitFor();
 await page.reload();
 await engine.waitFor();
 assert.equal(await checkpoint.count(),0);
 await page.getByRole('button',{name:'Resume saved checkpoint'}).tap();
 await page.getByText('No saved checkpoint in this session.',{exact:true}).waitFor();
 assert.equal(await checkpoint.count(),0);
 // Replay the native test driver on fresh storage, replacing the page between phases.
 await page.getByRole('button',{name:'Forget saved checkpoint'}).click();
 const driver=await readFile(new URL('../../world-test/checkpoint.js',import.meta.url),'utf8');
 for(const reopen of [false,true]){
  const view=await context.newPage();
  view.on('pageerror',error=>errors.push(error.message));
  await view.goto(url);
  let state;
  const deadline=Date.now()+30000;
  do{
   state=await view.evaluate(driver+'('+reopen+')');
   if(state==='passed')break;
   await view.waitForTimeout(150);
  }while(Date.now()<deadline);
  assert.equal(state,'passed');
  await view.close();
 }
 assert.deepEqual(outbound,[]);
 assert.deepEqual(errors,[]);
 console.log('Single-file World passed offline Chromium file-origin touch and explicit checkpoint resume.');
}finally{
 await browser?.close();
 await rm(dir,{recursive:true,force:true});
}
