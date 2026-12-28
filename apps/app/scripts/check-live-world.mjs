// Render the signed-in Games entry with a local match service, no credentials.
import {generateKeyPairSync,sign} from 'node:crypto';
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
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
    async function request(path,body,token){
     if(path==='/v1/auth/institution-access/world'){
      if(token==='forged')return {message:'world-offline-v1.'+body.challenge+'.1800000000000.1800000060000',signature:'AAAA'};
      if(token==='replay')return window.grant('a'.repeat(64),60000);
      if(token!=='student'||body.type!=='offline')throw Error('denied');
      return window.grant(body.challenge,window.ttl);
     }
     window.calls.push(path);
     return {balance:17,newGamesAllowed:!${cutover},games:[{id:'12345678',result:'X',board:Array(9).fill('')}]};
    }
    const root=createRoot(document.body);
    window.switchUser=token=>root.render(<LiveTicTacToe token={token} request={request}/>);
    window.switchUser('adult');
   `,resolveDir:process.cwd(),loader:'tsx'},
   define:{'import.meta.env.VITE_WORLD_VERIFICATION_KEY':JSON.stringify(publicKey.export({type:'spki',format:'der'}).toString('base64')),'import.meta.env.BASE_URL':JSON.stringify('/'),'import.meta.env.VITE_SCHOOLDAY_OFFLINE_WORLD':JSON.stringify(String(enabled)),'import.meta.env.VITE_SCHOOLDAY_WORLD_CUTOVER':JSON.stringify(String(cutover))},
   bundle:true,write:false,outfile:'entry.js',jsx:'automatic',minify:true,
  });
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  page.setDefaultTimeout(60000);
  await page.exposeFunction('grant',(challenge,ttl)=>{
   const now=Date.now(),message=['world-offline-v1',challenge,now,now+ttl].join('.');
   return {message,signature:sign('sha256',Buffer.from(message),privateKey).toString('base64')};
  });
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
  await history.waitFor();
  const play=page.getByRole('button',{name:'Play Schoolday World offline'});
  assert.equal(await play.count(),Number(enabled));
  if(enabled){
   await play.tap();
   await page.getByText(/World requires verified/).waitFor();
   assert.equal(await page.locator('canvas').count(),0);
   for(const user of ['forged','replay']){
    await page.evaluate(u=>window.switchUser(u),user);
    await page.getByText(/World requires verified/).waitFor({state:'detached'});
    await play.tap();
    await page.getByText(/World requires verified/).waitFor();
    assert.equal(await page.locator('canvas').count(),0);
   }
   await page.evaluate(()=>{window.ttl=1200;window.switchUser('student')});
   await page.getByText(/World requires verified/).waitFor({state:'detached'});
   await play.tap();
   await page.getByText(/Verify student access again/).waitFor();
   assert.equal(await page.locator('canvas').count(),0);
   await page.evaluate(()=>window.ttl=60000);
   await play.tap();
   await page.getByText(/^WebGL [12]$/).waitFor();
   const move=page.getByRole('group',{name:'World movement controls'});
   const campus=page.getByLabel('Campus position');
   for(let i=0;i<3;i++)await move.getByRole('button',{name:'right',exact:true}).tap();
   assert.equal(await campus.textContent(),'Campus position: -1, 0. Way blocked.');
   await move.focus();await page.keyboard.press('ArrowLeft');
   assert.equal(await campus.textContent(),'Campus position: -1.5, 0.');
   await page.getByLabel('Practice avatar').selectOption('teal');
   await page.getByText('Avatar saved for this session.').waitFor();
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
   await play.tap();
   await page.getByRole('group',{name:'World movement controls'}).waitFor();
   await page.evaluate(()=>window.switchUser('guest'));
   await history.waitFor();
   assert.equal(await page.locator('canvas').count(),0);
   assert.equal(await page.evaluate(()=>localStorage.length),0);
   await play.tap();
   await page.getByText(/World requires verified/).waitFor();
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
