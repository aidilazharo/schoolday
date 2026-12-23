// Synthetic local World fixture. No deployment, relay or user account required.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const pagePath='/__schoolday-world-fixture.html';
const entry='/__schoolday-world-fixture.js';
const id='\0schoolday-world-fixture';
const worldDisabled=process.env.SCHOOLDAY_TEST_WORLD_DISABLED==='true';
const server=await createServer({
 define:worldDisabled?{'import.meta.env.VITE_SCHOOLDAY_WORLD_LAB_ENABLED':JSON.stringify('false')}:{},
 mode:'pilot', server:{host:'127.0.0.1',port:0},
 optimizeDeps:{include:['react','react-dom/client','react/jsx-dev-runtime','chess.js','@babylonjs/core']},
 plugins:[{
  name:'world-keyboard-fixture',
  configureServer(vite){
   vite.middlewares.use(pagePath,(_request,response)=>{
    response.setHeader('Content-Type','text/html; charset=utf-8');
    response.end('<!doctype html><title>Fictional World lab</title><input aria-label="Outside World"><div id="root"></div><script type="module" src="'+entry+'"></script>');
   });
  },
  resolveId(url){if(url===entry)return id},
  load(url){
   if(url===id)return `
    import {createElement} from 'react';
    import {createRoot} from 'react-dom/client';
    import {Games} from '/src/Games.tsx';
    createRoot(document.getElementById('root')).render(createElement(Games,{adult:true}));
   `;
  },
 }],
});

let browser;
try{
 await server.listen();
 const origin=server.resolvedUrls.local[0];
 browser=await chromium.launch({
  executablePath:process.env.SCHOOLDAY_TEST_CHROMIUM,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
 });
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1100,height:1000}});
 const requests=[];
 await context.route('**/*',route=>{
  if(route.request().url().startsWith(origin))return route.continue();
  requests.push(route.request().url());
  return route.abort();
 });
 const page=await context.newPage();
 // The opt-out uses the same compiled setting as the app and has no
 // runtime store or release side effects.
 if(worldDisabled){
  await context.addInitScript(()=>{
   localStorage.setItem('schoolday.world.lab.practice.v1',JSON.stringify({version:1,reached:1}));
  });
  const scripts=[];
  page.on('request',request=>scripts.push(new URL(request.url()).pathname));
  await page.goto(new URL(pagePath,origin).href);
  const tic=page.getByRole('button',{name:'Tic-Tac-Toe',exact:true});
  const chess=page.getByRole('button',{name:'Chess',exact:true});
  await tic.waitFor();
  assert.equal(await tic.getAttribute('aria-pressed'),'true');
  assert.equal(await page.getByRole('button',{name:'Schoolday World',exact:true}).count(),0);
  const newGame=page.getByRole('button',{name:'New game',exact:true});
  const firstSquare=page.getByRole('button',{name:'Square 1',exact:true});
  await firstSquare.click();
  assert.equal(await firstSquare.textContent(),'X');
  await tic.click();
  assert.equal(await firstSquare.textContent(),'X','the selected Tic-Tac-Toe tab must not reset a move');
  await newGame.click();
  assert.equal(await firstSquare.textContent(),'');
  await chess.click();
  assert.equal(await chess.getAttribute('aria-pressed'),'true');
  await page.getByRole('button',{name:'e2',exact:true}).click();
  const e4=page.getByRole('button',{name:'e4',exact:true});
  await e4.click();
  await page.getByText('Black to move',{exact:true}).waitFor();
  await chess.press('Enter');
  assert.equal(await e4.textContent(),'♙','the selected Chess tab must not reset a move');
  await newGame.click();
  assert.equal(await e4.textContent(),'');
  await page.getByText('White to move',{exact:true}).waitFor();
  await tic.click();
  assert.equal(await tic.getAttribute('aria-pressed'),'true');
  assert.equal(await page.getByRole('group',{name:'World movement controls'}).count(),0);
  assert.ok(scripts.every(path=>!path.endsWith('/World.tsx')));
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('schoolday.world.lab.practice.v1'))),{version:1,reached:1});
  assert.deepEqual(requests,[]);
  console.log('World opt-out: Tic-Tac-Toe and Chess remain local, World was not loaded, and the saved checkpoint is unchanged.');
 }else{
 await page.goto(new URL(pagePath,origin).href);
 const world=page.getByRole('button',{name:'Schoolday World'});
 assert.equal(await page.getByRole('button',{name:'Tic-Tac-Toe'}).getAttribute('aria-pressed'),'true');
 await world.click();
 const movement=page.getByRole('group',{name:'World movement controls'});
 await page.getByText(/^WebGL [12]$/).waitFor();
 const avatar=page.getByLabel('Practice avatar');
 assert.equal(await avatar.inputValue(),'blue');
 await avatar.selectOption('teal');
 assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('schoolday.world.lab.avatar.v1'))),{version:1,preset:'teal'});
 const outside=page.getByRole('textbox',{name:'Outside World'});
 await outside.press('a');
 assert.equal(await outside.inputValue(),'a');
 assert.ok(await page.getByText('0 / 6',{exact:true}).isVisible());

 // The blue avatar starts at (-2,0); these actions reach the marker by (-3,2).
 await movement.getByRole('button',{name:'left'}).click();
 await movement.focus();
 await page.keyboard.press('a');
 for(let n=0;n<4;n++)await page.keyboard.press('ArrowUp');
 await page.getByText('1 / 6',{exact:true}).waitFor();

 // A delayed battery reading must not start a run across a hidden interval.
 await page.evaluate(()=>{
  let hidden=false;
  window.setBenchmarkFixtureHidden=value=>{hidden=value;document.dispatchEvent(new Event('visibilitychange'))};
  Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
  Object.defineProperty(navigator,'getBattery',{configurable:true,value:()=>new Promise(resolve=>{window.resolveBenchmarkBattery=()=>resolve({level:.5,charging:false})})});
 });
 const benchmark=page.getByRole('button',{name:'Run 60-second benchmark'});
 await benchmark.click();
 await page.waitForFunction(()=>typeof window.resolveBenchmarkBattery==='function');
 await page.evaluate(()=>{
  window.setBenchmarkFixtureHidden(true);
  window.setBenchmarkFixtureHidden(false);
  window.resolveBenchmarkBattery();
 });
 await page.getByRole('alert').filter({hasText:'The game left view before the benchmark started. Try again with the game visible.'}).waitFor({timeout:4000});
 assert.equal(await page.getByText(/^Benchmark running:/).count(),0);
 assert.ok(await page.getByText('1 / 6',{exact:true}).isVisible());
 await page.evaluate(()=>{
  delete document.hidden;
  Object.defineProperty(navigator,'getBattery',{configurable:true,value:async()=>null});
 });
 // An uninterrupted visible start still works, then stops without exporting.
 await benchmark.click();
 await page.getByText(/^Benchmark running:/).waitFor();
 await page.getByRole('button',{name:'Stop benchmark'}).click();
 await page.getByText(/^Benchmark running:/).waitFor({state:'hidden'});
 // Hold only the first completed run's ending sample. Advancing the
 // local measurement clock avoids waiting for two real 60-second runs.
 await page.evaluate(()=>{
  let adjustment=0,reads=0;
  const clock=performance.now.bind(performance);
  Object.defineProperty(performance,'now',{configurable:true,value:()=>clock()+adjustment});
  window.finishFixtureBenchmark=()=>{adjustment+=61_000};
  window.fixtureBatteryReads=()=>reads;
  Object.defineProperty(navigator,'getBattery',{configurable:true,value:()=>{
   reads++;
   if(reads===2)return new Promise(resolve=>{
    window.finishFirstFixtureSample=()=>resolve({level:.65,charging:false});
   });
   return Promise.resolve({level:reads===1?.8:reads===3?.4:.3,charging:false});
  }});
 });
 await benchmark.click();
 await page.waitForFunction(()=>window.fixtureBatteryReads()===1);
 await page.getByText(/^Benchmark running:/).waitFor();
 await page.evaluate(()=>window.finishFixtureBenchmark());
 await page.waitForFunction(()=>typeof window.finishFirstFixtureSample==='function');
 await benchmark.click();
 await page.waitForFunction(()=>window.fixtureBatteryReads()===3);
 await page.getByText(/^Benchmark running:/).waitFor();
 await page.evaluate(async()=>{
  window.finishFirstFixtureSample();
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 });
 const benchmarkReport=page.locator('.world-report');
 assert.equal(await benchmarkReport.count(),0,'an old result must not appear during the new run');
 await page.evaluate(()=>window.finishFixtureBenchmark());
 await benchmarkReport.waitFor();
 const measurements=JSON.parse(await benchmarkReport.textContent());
 assert.equal(measurements.startBattery,40);
 assert.equal(measurements.endBattery,30);
 await page.evaluate(()=>{
  // Keep the synthetic clock monotonic for the rest of this page.
  Object.defineProperty(navigator,'getBattery',{configurable:true,value:async()=>null});
 });

 // Optional readings must not block the benchmark or its final report.
 await page.evaluate(()=>{
  window.unansweredBatteryReads=0;
  Object.defineProperty(navigator,'getBattery',{configurable:true,value:()=>{
   window.unansweredBatteryReads++;
   return new Promise(()=>{});
  }});
 });
 await benchmark.click();
 await page.getByText(/^Benchmark running:/).waitFor({timeout:3000});
 await page.evaluate(()=>window.finishFixtureBenchmark());
 await benchmarkReport.waitFor({timeout:3000});
 const noBattery=JSON.parse(await benchmarkReport.textContent());
 assert.equal(noBattery.startBattery,null);
 assert.equal(noBattery.endBattery,null);
 assert.equal(noBattery.seconds,60);
 assert.ok(noBattery.frames>0);
 assert.equal(await page.evaluate(()=>window.unansweredBatteryReads),2);
 // The benchmark start resets the quest; collect the same marker on re-entry.
 await movement.getByRole('button',{name:'right'}).click();
 await movement.getByRole('button',{name:'left'}).click();
 await page.getByText('1 / 6',{exact:true}).waitFor();

 // The obstacle route is optional and has its own in-memory position and progress.
 const practice=page.getByRole('button',{name:'Practice obstacle course'});
 await practice.press('Enter');
 await page.getByText('Checkpoints: 0 / 3.',{exact:true}).waitFor();
 assert.ok(await movement.evaluate(element=>element===document.activeElement),'practice must focus movement');
 assert.ok(await page.getByRole('button',{name:'Return to checkpoint'}).isDisabled());
 assert.equal(await page.getByRole('button',{name:'Run 60-second benchmark'}).count(),0);
 for(let n=0;n<7;n++)await page.keyboard.press('ArrowRight');
 await page.getByText('Checkpoints: 0 / 3. Way blocked.',{exact:true}).waitFor();
 for(const key of ['a','a','w','w','w','w','w','w'])await page.keyboard.press(key);
 await page.getByText('Checkpoints: 1 / 3.',{exact:true}).waitFor();
 await movement.getByRole('button',{name:'left'}).click();
 await page.getByRole('button',{name:'Return to checkpoint'}).click();
 await page.getByText('Checkpoints: 1 / 3.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Save checkpoint'}).click();
 await page.getByText('Checkpoint saved on this browser.',{exact:true}).waitFor();
 assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('schoolday.world.lab.practice.v1'))),{version:1,reached:1});
 // Lose the actual WebGL context in the local renderer, then retry
 // without discarding either the current course or the saved checkpoint.
 await page.locator('canvas.world-canvas').evaluate(canvas=>{
  const gl=canvas.getContext('webgl2')??canvas.getContext('webgl');
  const extension=gl?.getExtension('WEBGL_lose_context');
  if(!extension)throw Error('Fixture requires WebGL context-loss simulation');
  extension.loseContext();
 });
 const midGameRecovery=page.getByRole('group',{name:'World graphics recovery'});
 await midGameRecovery.waitFor({timeout:5000});
 assert.ok(await movement.getByRole('button',{name:'up'}).isDisabled());
 await page.getByRole('alert').filter({hasText:'3D graphics were interrupted'}).waitFor();
 await midGameRecovery.getByRole('button',{name:'Retry 3D graphics'}).click();
 await page.getByText(/^WebGL [12]$/).waitFor();
 await midGameRecovery.waitFor({state:'detached'});
 await page.getByText('Checkpoints: 1 / 3.',{exact:true}).waitFor();
 assert.ok(await movement.getByRole('button',{name:'up'}).isEnabled());
 assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('schoolday.world.lab.practice.v1'))),{version:1,reached:1});
 await page.getByRole('button',{name:'Restart obstacle course'}).click();
 await page.getByText('Checkpoints: 0 / 3.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Back to collection quest'}).press('Enter');
 await page.getByText('1 / 6',{exact:true}).waitFor();
 assert.ok(await practice.evaluate(element=>element===document.activeElement),'returning must focus the practice button');

 // A new document must not resume automatically; explicit resume reads the durable point.
 await page.reload();
 assert.equal(await page.getByRole('button',{name:'Tic-Tac-Toe'}).getAttribute('aria-pressed'),'true');
 await world.click();
 await page.getByText(/^WebGL [12]$/).waitFor();
 assert.equal(await page.getByText('Checkpoints: 1 / 3.',{exact:true}).count(),0);
 assert.equal(await avatar.inputValue(),'teal');
 const resume=page.getByRole('button',{name:'Resume saved checkpoint'});
 await resume.press('Enter');
 await page.getByText('Checkpoints: 1 / 3.',{exact:true}).waitFor();
 assert.ok(await movement.evaluate(element=>element===document.activeElement),'a playable checkpoint must focus movement');
 await page.getByRole('button',{name:'Forget saved checkpoint'}).click();
 await page.getByText('Saved checkpoint forgotten. Current practice is unchanged.',{exact:true}).waitFor();
 assert.ok(await page.getByText('Checkpoints: 1 / 3.',{exact:true}).isVisible());
 await resume.click();
 await page.getByText('No saved checkpoint on this browser.',{exact:true}).waitFor();
 assert.ok(await page.getByText('Checkpoints: 1 / 3.',{exact:true}).isVisible());

 // Finish the last segment through actual movement, not by loading a completed save.
 await page.evaluate(()=>localStorage.setItem('schoolday.world.lab.practice.v1',JSON.stringify({version:1,reached:2})));
 await resume.press('Enter');
 await page.getByText('Checkpoints: 2 / 3.',{exact:true}).waitFor();
 assert.ok(await movement.evaluate(element=>element===document.activeElement));
 for(const [key,count] of [['ArrowRight',10],['ArrowUp',6]]){
  for(let i=0;i<count;i++)await page.keyboard.press(key);
 }
 await page.getByText('Course complete.',{exact:true}).waitFor();
 const restartAfterFinish=page.getByRole('button',{name:'Restart obstacle course'});
 assert.ok(await restartAfterFinish.evaluate(element=>element===document.activeElement),'finishing with the keyboard must move focus to restart');
 await page.keyboard.press('Enter');
 await page.getByText('Checkpoints: 0 / 3.',{exact:true}).waitFor();
 assert.ok(await movement.evaluate(element=>element===document.activeElement),'restart returns focus to playable movement');
 assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('schoolday.world.lab.practice.v1'))),{version:1,reached:2});

 await page.evaluate(()=>localStorage.setItem('schoolday.world.lab.practice.v1',JSON.stringify({version:1,reached:3})));
 await resume.press('Enter');
 await page.getByText('Course complete.',{exact:true}).waitFor();
 const restart=page.getByRole('button',{name:'Restart obstacle course'});
 assert.ok(await restart.evaluate(element=>element===document.activeElement),'a completed checkpoint must focus restart');

 await page.getByLabel('Mode').selectOption('online');
 await page.getByText('Off',{exact:true}).waitFor();
 assert.equal(await movement.getAttribute('tabindex'),null);
 assert.equal(await avatar.count(),0);
 assert.equal(await page.getByRole('button',{name:'Use text-only practice'}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Describe next step'}).count(),0);
 assert.equal(await practice.count(),0);
 assert.equal(await resume.count(),0);
 assert.equal(await page.getByRole('button',{name:'Return to checkpoint'}).count(),0);
 assert.ok(await movement.getByRole('button',{name:'up'}).isDisabled());

 // A fresh application instance retains its default game. Force only the
 // rendering failure in this browser; no network, scores or launcher change.
 const recovery=await context.newPage();
 await recovery.addInitScript(()=>{
  localStorage.setItem('schoolday.world.lab.practice.v1',JSON.stringify({version:1,reached:1}));
  const original=HTMLCanvasElement.prototype.getContext;
  window.blockFixtureWebGL=true;
  HTMLCanvasElement.prototype.getContext=function(type,...options){
   if(window.blockFixtureWebGL&&['webgl','webgl2','experimental-webgl'].includes(type))return null;
   return original.call(this,type,...options);
  };
 });
 await recovery.goto(new URL(pagePath,origin).href);
 assert.equal(await recovery.getByRole('button',{name:'Tic-Tac-Toe',exact:true}).getAttribute('aria-pressed'),'true');
 const openWorld=recovery.getByRole('button',{name:'Schoolday World',exact:true});
 await openWorld.click();
 const graphics=recovery.getByRole('group',{name:'World graphics recovery'});
 await graphics.waitFor();
 assert.equal(await recovery.getByRole('button',{name:'Practice obstacle course'}).isDisabled(),true);
 await recovery.getByRole('button',{name:'Use text-only practice'}).click();
 await recovery.getByText('Text-only practice. 3D graphics off.',{exact:true}).waitFor();
 assert.equal(await recovery.locator('canvas.world-canvas').count(),0);
 await recovery.getByRole('button',{name:'Resume saved checkpoint'}).click();
 await recovery.getByText('Checkpoints: 1 / 3.',{exact:true}).waitFor();
 const cue=recovery.getByRole('status',{name:'Course directions'});
 const next=recovery.getByRole('button',{name:'Describe next step'});
 const arrow={Up:'ArrowUp',Right:'ArrowRight',Down:'ArrowDown',Left:'ArrowLeft'};
 const controls=recovery.getByRole('group',{name:'World movement controls'});
 for(let steps=0;steps<50;steps++){
  if(await recovery.getByText('Course complete.',{exact:true}).count())break;
  await next.click();
  const direction=(await cue.textContent()).match(/Next step: (Up|Right|Down|Left)/)?.[1];
  assert.ok(direction,'cue must give a valid move without moving the avatar');
  await controls.press(arrow[direction]);
  await recovery.waitForFunction(()=>document.querySelector('[aria-label="Course directions"]')?.textContent==='',{},{timeout:5000});
 }
 await recovery.getByText('Course complete.',{exact:true}).waitFor();
 await recovery.getByRole('button',{name:'Return to 3D practice'}).click();
 await graphics.waitFor();
 await graphics.getByRole('button',{name:'Open local Chess'}).click();
 assert.equal(await recovery.getByRole('button',{name:'Chess',exact:true}).getAttribute('aria-pressed'),'true');
 assert.deepEqual(await recovery.evaluate(()=>JSON.parse(localStorage.getItem('schoolday.world.lab.practice.v1'))),{version:1,reached:1});
 await openWorld.click();
 await graphics.waitFor();
 await recovery.evaluate(()=>{window.blockFixtureWebGL=false});
 await graphics.getByRole('button',{name:'Retry 3D graphics'}).click();
 await recovery.getByText(/^WebGL [12]$/).waitFor();
 await graphics.waitFor({state:'detached'});
 await recovery.getByRole('button',{name:'Resume saved checkpoint'}).click();
 await recovery.getByText('Checkpoints: 1 / 3.',{exact:true}).waitFor();
 await recovery.close();
 assert.deepEqual(requests,[]);
 console.log('Local World keyboard/touch, durable obstacle checkpoints, default game, multiplayer gate, and graphics recovery checks passed');
 }
}finally{
 await browser?.close();
 await server.close();
}
