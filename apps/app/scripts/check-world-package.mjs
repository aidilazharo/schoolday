// Build a test-only World package and serve the exact same bytes under two
// synthetic native asset prefixes. Requires Playwright and Chromium.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readStagedWorldPackage,stageWorldLabPackages} from './stage-world-lab.mjs';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {buildStandaloneWorldPackage} from './build-world-package.mjs';

const targets=new Map([['/android-assets/world/','android'],['/ios-resources/test/world/','ios']]);
const viewports=[
 {name:'phone portrait',width:390,height:844},
 {name:'tablet landscape',width:1180,height:820},
];
const avatarKey='schoolday.world.lab.avatar.v1';
const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8'};
const temp=await mkdtemp(join(tmpdir(),'schoolday-world-browser-'));
let server,browser;
try{
 const stage=join(temp,'staged');
 await stageWorldLabPackages(stage,await buildStandaloneWorldPackage());
 const targetsWithFiles=new Map(await Promise.all([...targets].map(async ([prefix,platform])=>[
  prefix,await readStagedWorldPackage(stage,platform),
 ])));
 server=createServer((req,res)=>{
  const url=req.url??'';
  const prefix=[...targets.keys()].find(value=>url.startsWith(value));
  const files=targetsWithFiles.get(prefix);
  const path=prefix?url.slice(prefix.length)||'index.html':'';
  if(req.method!=='GET'||!files?.has(path)){res.writeHead(404).end();return}
  res.writeHead(200,{'content-type':mime[path.split('.').at(-1)]}).end(files.get(path));
 });
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({
  executablePath:process.env.SCHOOLDAY_TEST_CHROMIUM,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
 });
 for(const prefix of targets.keys())for(const {name,width,height} of viewports){
  const scope=prefix+' ('+name+')';
  const context=await browser.newContext({
   serviceWorkers:'block',isMobile:true,hasTouch:true,viewport:{width,height},
  });
  const outbound=[],missing=[],errors=[];
  await context.route('**/*',route=>{
   if(route.request().url().startsWith(origin+prefix))return route.continue();
   outbound.push(route.request().url());return route.abort();
  });
  try{
   const page=await context.newPage();
   page.setDefaultTimeout(15_000);
   page.on('pageerror',error=>errors.push(error.message));
   page.on('response',response=>{if(!response.ok())missing.push(response.status())});
   const engine=page.getByText(/^WebGL [12]$/);
   const practice=page.getByRole('button',{name:'Practice obstacle course'});
   const movement=page.getByRole('group',{name:'World movement controls'});
   const checkpoint=page.getByText('Checkpoints: 1 / 3.',{exact:true});
   const verifyCue=prefix==='/android-assets/world/'&&name==='tablet landscape';
   const describe=page.getByRole('button',{name:'Describe next step',exact:true});
   const cue=page.getByRole('status',{name:'Course directions',exact:true});
   const cueAtStart='Checkpoint 1 of 3. Next step: Up. 10 moves remaining.';
   const cueAfterMove='Checkpoint 1 of 3. Next step: Up. 9 moves remaining.';
   async function requestCue(){
    await describe.focus();
    await describe.press('Enter');
   }
   await page.goto(origin+prefix);
   await engine.waitFor();
   const relay=page.getByText('Campus Maths Relay',{exact:true});
   const tapRelay=async name=>page.getByRole('button',{name,exact:true}).tap();
   await relay.tap();
   await tapRelay('12');
   await tapRelay('Save relay');
   await page.reload();
   await engine.waitFor();
   await relay.tap();
   await page.getByText('You 0 m · Pace team 0 m',{exact:true}).waitFor();
   await tapRelay('Restore relay');
   await page.getByText('You 4 m · Pace team 3 m',{exact:true}).waitFor();
   for(const answer of ['12','15','4'])await tapRelay(answer);
   await page.getByRole('heading',{name:'You win',exact:true}).waitFor();
   await tapRelay('Forget relay');
   await tapRelay('Restore relay');
   await page.getByText('No valid save. Race unchanged.',{exact:true}).waitFor();
   await relay.tap();
   const drill=page.getByText('Court passing drill',{exact:true});
   await drill.tap();
   await tapRelay('Install Return Pass');
   for(const target of [2,7,6,1])await tapRelay('Square '+target);
   await page.getByText('Drill complete. No rewards.').waitFor();
   await tapRelay('Download drill');
   await page.reload();
   await engine.waitFor();
   await drill.tap();
   await tapRelay('Open drill');
   await tapRelay('Square 3');
   await page.getByText('Try another square.').waitFor();
   for(const target of [1,6,7,2])await tapRelay('Square '+target);
   await page.getByText('Drill complete. No rewards.').waitFor();
   await page.evaluate(()=>localStorage.setItem('schoolday.world.lab.pack.v1','{"script":"invalid"}'));
   await tapRelay('Open drill');
   await page.getByText('No valid pack. Download to play.').waitFor();
   await tapRelay('Download drill');
   await tapRelay('Remove drill');
   await tapRelay('Open drill');
   await page.getByText('No valid pack. Download to play.').waitFor();
   await drill.tap();
   const trail=page.getByText('Raindrop Trail',{exact:true});
   const atStop=async name=>page.getByRole('heading',{name,exact:true}).waitFor();
   await trail.tap();
   await tapRelay('Freeze');
   await page.getByText(/Freezing makes solid ice/).waitFor();
   await atStop('School pond');
   for(const action of ['Evaporate','Condense','Fall as rain','Save trail','Join the stream','Flow downhill'])await tapRelay(action);
   await atStop('Back at the pond');
   await page.reload();
   await engine.waitFor();
   await trail.tap();
   await atStop('School pond');
   await tapRelay('Restore trail');
   await atStop('Rain on the hillside');
   await tapRelay('Soak into soil');
   await tapRelay('Loose gravel');
   await atStop('Back at the pond');
   await tapRelay('Restart trail');
   await tapRelay('Forget trail');
   await tapRelay('Restore trail');
   await page.getByText('No valid trail save. Journey unchanged.').waitFor();
   await atStop('School pond');
   await trail.tap();
   const bridge=page.locator('summary').filter({hasText:'Block Bridge'});
   await bridge.tap();
   for(const [row,col] of [[1,1],[2,1],[2,2],[2,3]]){
    await page.getByRole('button',{name:'Row '+row+', column '+col,exact:true}).tap();
   }
   await page.getByText('Challenge complete. No rewards.').waitFor();
   await page.getByRole('button',{name:'Save bridge',exact:true}).tap();
   await page.reload();
   await engine.waitFor();
   await bridge.tap();
   await page.getByRole('button',{name:'Restore bridge',exact:true}).tap();
   await page.getByText('Challenge complete. No rewards.').waitFor();
   await page.getByRole('button',{name:'Forget saved bridge'}).tap();
   await bridge.tap();
   const avatar=page.getByRole('combobox',{name:'Practice avatar',exact:true});
   await avatar.waitFor();
   assert.equal(await avatar.inputValue(),'blue',scope+' defaults to a safe avatar');
   await avatar.focus();
   await avatar.press('ArrowDown');
   await page.getByText('Avatar saved on this browser.',{exact:true}).waitFor();
   assert.equal(await avatar.inputValue(),'violet',scope+' supports keyboard selection');
   assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),avatarKey),{version:1,preset:'violet'});
   if(verifyCue)assert.equal(await describe.count(),0,'Collection quest does not offer practice directions');
   await practice.tap();
   const noProgress=page.getByText('Checkpoints: 0 / 3.',{exact:true});
   await noProgress.waitFor();
   if(verifyCue){
    await requestCue();
    await cue.getByText(cueAtStart,{exact:true}).waitFor();
    await requestCue();
    assert.equal(await cue.textContent(),cueAtStart,'Repeated directions do not move the avatar');
    assert.ok(await noProgress.isVisible(),'Describing a route does not award a checkpoint');
    await movement.getByRole('button',{name:'up',exact:true}).tap();
    await cue.getByText(cueAtStart,{exact:true}).waitFor({state:'hidden'});
    assert.equal(await cue.textContent(),'','Moving clears the stale direction');
    await requestCue();
    await cue.getByText(cueAfterMove,{exact:true}).waitFor();
    await movement.getByRole('button',{name:'down',exact:true}).tap();
    await cue.getByText(cueAfterMove,{exact:true}).waitFor({state:'hidden'});
   }
   assert.ok(await movement.isVisible(),scope+' must present movement controls');
   // Use genuine Chromium touch input in the phone fixture; the other
   // layouts still cover one-step taps against the exact same package.
   if(prefix==='/android-assets/world/'&&name==='phone portrait'){
    const cdp=await context.newCDPSession(page);
    const control=direction=>movement.getByRole('button',{name:direction,exact:true});
    async function touchStart(direction){
     const button=control(direction);
     await button.scrollIntoViewIfNeeded();
     const box=await button.boundingBox();
     assert.ok(box);
     await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',
      touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2,id:1}]});
    }
    const touchStop=type=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:[]});
    await touchStart('up');
    await touchStop('touchCancel');
    await touchStart('right');
    await page.getByText('Checkpoints: 0 / 3. Way blocked.',{exact:true}).waitFor({timeout:5000});
    await touchStop('touchEnd');
    await control('left').tap();
    await control('left').tap();
    for(let i=0;i<5;i++)await control('up').tap();
    assert.equal(await checkpoint.count(),0,'a cancelled touch must not add movement');
    await touchStart('up');
    await checkpoint.waitFor({timeout:5000});
    // At a checkpoint, movement stops even if the finger stays down.
    await page.waitForTimeout(350);
    await touchStop('touchEnd');
    await cdp.detach();
   }else{
    for(const [direction,repeats] of [['right',7],['left',2],['up',6]]){
     const button=movement.getByRole('button',{name:direction,exact:true});
     for(let i=0;i<repeats;i++)await button.tap();
    }
   }
   await checkpoint.waitFor();
   await page.getByRole('button',{name:'Save checkpoint'}).tap();
   await page.getByText('Checkpoint saved on this browser.',{exact:true}).waitFor();
   if(verifyCue){
    await movement.getByRole('button',{name:'left',exact:true}).tap();
    await requestCue();
    const displaced=cue.getByText(/^Checkpoint 2 of 3\. Next step: (Up|Right|Down|Left)\. [1-9][0-9]* moves? remaining\.$/);
    await displaced.waitFor();
    const displacedText=await cue.textContent();
    await page.getByRole('button',{name:'Resume saved checkpoint'}).tap();
    await displaced.waitFor({state:'hidden'});
    assert.equal(await cue.textContent(),'','Resuming clears the stale direction');
    await requestCue();
    await displaced.waitFor();
    assert.notEqual(await cue.textContent(),displacedText,'Resuming recalculates from the canonical checkpoint');
    const useText=page.getByRole('button',{name:'Use text-only practice',exact:true});
    const return3D=page.getByRole('button',{name:'Return to 3D practice',exact:true});
    const canvas=page.getByLabel('3D campus world',{exact:true});
    const bench=page.getByRole('button',{name:'Run 60-second benchmark',exact:true});
    await useText.focus();
    await useText.press('Enter');
    await page.getByText('Text-only practice. 3D graphics off.',{exact:true}).waitFor();
    assert.equal(await canvas.count(),0,'Text practice must not mount a canvas');
    assert.equal(await bench.count(),0,'Text practice must not offer a benchmark');
    await checkpoint.waitFor();
    await movement.focus();
    await movement.press('ArrowLeft');
    await requestCue();
    await displaced.waitFor();
    const textCue=await cue.textContent();
    assert.equal(textCue,displacedText,'Keyboard in text mode uses the same course model');
    await return3D.focus();
    await return3D.press('Enter');
    await engine.waitFor();
    await canvas.waitFor();
    await checkpoint.waitFor();
    await requestCue();
    await displaced.waitFor();
    assert.equal(await cue.textContent(),textCue,'Returning to 3D preserves position and checkpoint');
    await page.getByRole('button',{name:'Back to collection quest',exact:true}).tap();
    await describe.waitFor({state:'detached'});
   }

   await page.reload();
   await engine.waitFor();
   await page.getByText('Saved avatar restored.',{exact:true}).waitFor();
   assert.equal(await avatar.inputValue(),'violet',scope+' persists the avatar across reload');
   assert.equal(await checkpoint.count(),0,scope+' must not restore progress without a tap');
   await page.getByRole('button',{name:'Resume saved checkpoint'}).tap();
   await checkpoint.waitFor();

   for(const bad of ['{bad JSON',JSON.stringify({version:1,preset:'unknown'})]){
    await page.evaluate(({key,value})=>localStorage.setItem(key,value),{key:avatarKey,value:bad});
    await page.reload();
    await engine.waitFor();
    assert.equal(await avatar.inputValue(),'blue',scope+' falls back safely from bad avatar storage');
    assert.equal(await page.getByText('Saved avatar restored.',{exact:true}).count(),0);
    assert.equal(await checkpoint.count(),0,scope+' avatar storage must not implicitly restore progress');
   }
   if(verifyCue){
    const noGraphics=await context.newPage();
    try{
     noGraphics.setDefaultTimeout(15_000);
     noGraphics.on('pageerror',error=>errors.push(error.message));
     noGraphics.on('response',response=>{if(!response.ok())missing.push(response.status())});
     await noGraphics.addInitScript(()=>{
      const getContext=HTMLCanvasElement.prototype.getContext;
      window.fixtureWebGLAttempts=0;
      HTMLCanvasElement.prototype.getContext=function(type,...args){
       if(/webgl/i.test(type)){window.fixtureWebGLAttempts++;return null;}
       return getContext.call(this,type,...args);
      };
     });
     await noGraphics.goto(origin+prefix);
     await noGraphics.getByRole('group',{name:'World graphics recovery'}).waitFor();
     const attempts=await noGraphics.evaluate(()=>window.fixtureWebGLAttempts);
     assert.ok(attempts>0,'Fixture must simulate unavailable WebGL');
     await noGraphics.getByRole('button',{name:'Use text-only practice',exact:true}).click();
     await noGraphics.getByText('Text-only practice. 3D graphics off.',{exact:true}).waitFor();
     assert.equal(await noGraphics.getByLabel('3D campus world',{exact:true}).count(),0);
     assert.equal(await noGraphics.getByRole('button',{name:'Run 60-second benchmark',exact:true}).count(),0);
     await noGraphics.getByRole('button',{name:'Describe next step',exact:true}).click();
     await noGraphics.getByText(cueAtStart,{exact:true}).waitFor();
     const directions=noGraphics.getByRole('group',{name:'World movement controls'});
     await directions.focus();
     for(const [key,count] of [['ArrowUp',6],['ArrowRight',4]]){
      for(let i=0;i<count;i++)await directions.press(key);
     }
     await noGraphics.getByText('Checkpoints: 1 / 3.',{exact:true}).waitFor();
     assert.equal(await noGraphics.evaluate(()=>window.fixtureWebGLAttempts),attempts,
      'Text practice must not request a new WebGL context');
    }finally{await noGraphics.close()}
   }
   assert.deepEqual(outbound,[],scope+' must not load remote or absolute-path assets');
   assert.deepEqual(missing,[],scope+' assets must respond');
   assert.deepEqual(errors,[],scope+' must not raise browser runtime errors');
   console.log('Standalone World packaging passed '+scope+': touch progress, explicit checkpoint restore and keyboard avatar persistence'+(verifyCue?' and on-demand course directions, and graphics-free practice.':'.'));
  }finally{await context.close()}
 }
}finally{
 await browser?.close();
 if(server?.listening)await new Promise(resolve=>server.close(resolve));
 await rm(temp,{recursive:true,force:true});
}
