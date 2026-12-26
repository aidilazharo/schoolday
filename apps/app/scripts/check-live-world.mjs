// Render the signed-in Games entry with a local match service, no credentials.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const browser=await chromium.launch({executablePath:process.env.SCHOOLDAY_TEST_CHROMIUM,
 args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
 for(const [enabled,cutover] of [[false,false],[true,false],[true,true]]){
  const {outputFiles}=await build({
   stdin:{contents:`
    import {createRoot} from 'react-dom/client';
    import {LiveTicTacToe} from './src/LiveTicTacToe';
    window.calls=[];
    async function request(path){
     window.calls.push(path);
     return {balance:17,newGamesAllowed:!${cutover},games:[{id:'12345678',result:'X',board:Array(9).fill('')}]};
    }
    createRoot(document.body).render(<LiveTicTacToe token="fixture" request={request}/>);
   `,resolveDir:process.cwd(),loader:'tsx'},
   define:{'import.meta.env.BASE_URL':JSON.stringify('/'),'import.meta.env.VITE_SCHOOLDAY_OFFLINE_WORLD':JSON.stringify(String(enabled)),'import.meta.env.VITE_SCHOOLDAY_WORLD_CUTOVER':JSON.stringify(String(cutover))},
   bundle:true,write:false,outfile:'entry.js',jsx:'automatic',minify:true,
  });
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  page.setDefaultTimeout(15000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>route.request().url()==='https://schoolday.test/'
   ?route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'})
   :route.abort());
  await page.goto('https://schoolday.test/');
  await page.context().setOffline(true);
  for(const file of outputFiles){
   if(file.path.endsWith('.css'))await page.addStyleTag({content:file.text});
   else await page.addScriptTag({content:file.text});
  }
  const history=page.getByLabel('My games');
  if(!cutover)await history.waitFor();
  const play=page.getByRole('button',{name:'Play Schoolday World offline'});
  assert.equal(await play.count(),Number(enabled&&!cutover));
  if(enabled){
   if(!cutover)await play.tap();
   await page.getByText(/^WebGL [12]$/).waitFor();
   const move=page.getByRole('group',{name:'World movement controls'});
   const campus=page.getByLabel('Campus position');
   for(let i=0;i<3;i++)await move.getByRole('button',{name:'right',exact:true}).tap();
   assert.equal(await campus.textContent(),'Campus position: -1, 0. Way blocked.');
   await move.focus();await page.keyboard.press('ArrowLeft');
   assert.equal(await campus.textContent(),'Campus position: -1.5, 0.');
   await page.getByLabel('Practice avatar').selectOption('teal');
   await page.getByText('Avatar saved on this browser.').waitFor();
   await page.getByLabel('FPS cap').selectOption('20');
   await page.getByRole('button',{name:'Use text-only practice'}).tap();
   await page.getByText('Text-only practice. 3D graphics off.').waitFor();
   assert.equal(await page.locator('canvas').count(),0);
   await page.getByRole('button',{name:'Describe next step'}).tap();
   assert.match(await page.getByLabel('Course directions').textContent(),/Next step:/);
   await page.getByRole('button',{name:'Return to 3D practice'}).tap();
   await page.getByText(/^WebGL [12]$/).waitFor();
   await page.getByRole('button',{name:'Back to collection quest'}).tap();
   await page.getByRole('button',{name:'Practice obstacle course'}).tap();
   await page.getByRole('group',{name:'World movement controls'}).waitFor();
   await page.setViewportSize({width:1180,height:820});
   assert.equal(await history.count(),0);
   await page.getByRole('button',{name:cutover?'Existing games and results':'Back to Tic-tac-toe'}).tap();
   await history.waitFor();
  }
  assert.match(await history.textContent(),/Completed/);
  assert.equal(await page.getByRole('button',{name:'Create game'}).count(),Number(!cutover));
  assert.equal(await page.getByRole('button',{name:'Join existing game'}).count(),1);
  assert.match(await page.locator('strong').first().textContent(),/17/);
  assert.ok(await page.evaluate(()=>window.calls.every(path=>path==='/v1/auth/games/tic/list')));
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log('Live Games World launcher, local practice, history, balance and rollback passed.');
} finally { await browser.close(); }
