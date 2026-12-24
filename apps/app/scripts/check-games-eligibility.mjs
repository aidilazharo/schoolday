// Internal-only Games fixture. The socket double never opens a connection.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-game-eligibility.html',entry='/__sd-game-eligibility.mjs',id='\0sd-game-eligibility';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','chess.js']},
 plugins:[{
  name:'synthetic-games-eligibility',
  configureServer(vite){vite.middlewares.use(html,(_req,res)=>{
   res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Local kids-safe games fixture</title><div id="root"></div><script type="module" src="'+entry+'"></script>');
  })},
  resolveId(url){if(url===entry)return id},
  load(url){if(url===id)return `
   import {createElement,useState} from 'react';import {createRoot} from 'react-dom/client';
   import {Games} from '/src/Games.tsx';import {initial} from '/src/gameModel.ts';
   const sockets=[];
   const roomState=()=>{const state=initial('tic');state.board[3]='O';return {type:'state',ready:true,seat:0,state}};
   class SocketDouble{
    static OPEN=1;
    readyState=0;
    closeCount=0;
    sent=[];
    constructor(){sockets.push(this)}
    send(message){this.sent.push(JSON.parse(message).type)}
    close(){this.closeCount++;this.readyState=3}
   }
   window.WebSocket=SocketDouble;
   window.fixtureEvidence=()=>sockets.map(s=>({closed:s.closeCount,sent:s.sent.slice()}));
   window.worldFrame=extra=>{
    const socket=sockets.at(-1);
    if(!socket.readyState){socket.readyState=1;socket.onopen()}
    socket.onmessage({data:JSON.stringify({type:'state',seat:0,ready:true,state:{...initial('world'),...extra}})});
   };
   window.capturePendingOpen=()=>{
    const socket=sockets.at(-1),deliver=socket.onopen;
    if(typeof deliver!=='function')throw Error('Fixture expected an ordinary pending open callback');
    window.deliverPendingOpen=()=>deliver();
   };
   window.completeConnection=()=>{
    const socket=sockets.at(-1);socket.readyState=SocketDouble.OPEN;socket.onopen?.();
    socket.onmessage?.({data:JSON.stringify(roomState())});
   };
   window.capturePendingState=()=>{
    const socket=sockets.at(-1),deliver=socket.onmessage;
    if(typeof deliver!=='function')throw Error('Fixture expected an ordinary queued state callback');
    window.deliverPendingState=()=>deliver({data:JSON.stringify(roomState())});
   };
   function Host(){
    const [adult,setAdult]=useState(false);window.fixtureAdult=setAdult;
    return createElement(Games,{adult});
   }
   createRoot(document.getElementById('root')).render(createElement(Host));
  `;}
 }]
});
let browser;
try{
 await server.listen();
 const url=new URL(html,server.resolvedUrls.local[0]);
 assert.equal(url.hostname,'127.0.0.1');
 browser=await chromium.launch(process.env.SCHOOLDAY_TEST_CHROMIUM?{executablePath:process.env.SCHOOLDAY_TEST_CHROMIUM}:{});
 const context=await browser.newContext({serviceWorkers:'block'});
 let egress=0;
 await context.route('**/*',route=>{
  if(new URL(route.request().url()).origin===url.origin)return route.continue();
  egress++;return route.abort();
 });
 const page=await context.newPage(),errors=[],failed=[];
 page.setDefaultTimeout(15000);
 page.on('requestfailed',request=>failed.push(new URL(request.url()).pathname+': '+request.failure()?.errorText));
 page.on('response',response=>{if(!response.ok()&&response.status()!==304)failed.push(new URL(response.url()).pathname+': '+response.status())});
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(url.href);
 const mode=page.getByRole('combobox',{name:/^Mode/});
 const privateMode=mode.getByRole('option',{name:'Private multiplayer (adult demo)',exact:true});
 const join=page.getByRole('button',{name:'Join',exact:true});
 const endpoint=page.getByLabel('Signalling endpoint',{exact:true});
 const room=page.getByLabel('Private room code',{exact:true});
 const board=page.getByRole('button',{name:'Square 4',exact:true});
 const evidence=()=>page.evaluate(()=>window.fixtureEvidence());
 const storage=()=>page.evaluate(()=>[Object.entries(localStorage).sort(),Object.entries(sessionStorage).sort()]);
 const setAdult=adult=>page.evaluate(value=>window.fixtureAdult(value),adult);
 const relay='wss://fixture.invalid/games',roomCode='a'.repeat(64);
 try{await mode.waitFor()}catch(error){throw Error('Games fixture did not load: '+JSON.stringify({errors,failed,body:await page.locator('body').innerText()}),{cause:error})}
 const beforeStorage=await storage();
 assert.equal(await privateMode.count(),0);
 assert.equal(await join.count(),0);
 assert.deepEqual(await evidence(),[]);

 async function start(){
  await setAdult(true);
  await privateMode.waitFor({state:'attached'});
  assert.equal(await mode.inputValue(),'local','Restoring eligibility should keep local mode');
  await mode.selectOption('online');
  assert.equal(await room.inputValue(),'');
  assert.notEqual(await endpoint.inputValue(),relay);
  await endpoint.fill(relay);
  await room.fill(roomCode);
  await join.click();
  await page.getByText('Connecting',{exact:true}).waitFor();
 }
 async function revoke(){
  await setAdult(false);
  await endpoint.waitFor({state:'detached'});
  assert.equal(await mode.inputValue(),'local');
  assert.equal(await privateMode.count(),0);
  assert.equal(await join.count(),0);
 }

 await start();
 await page.evaluate(()=>window.capturePendingOpen());
 await revoke();
 await page.evaluate(()=>window.deliverPendingOpen());
 assert.deepEqual(await evidence(),[{closed:1,sent:[]}]);

 await start();
 await page.evaluate(()=>window.completeConnection());
 await page.getByText('Both players connected',{exact:true}).waitFor();
 assert.equal(await board.innerText(),'O','Synthetic room state should be visible while eligible');
 await page.evaluate(()=>window.capturePendingState());
 await revoke();
 await page.evaluate(()=>window.deliverPendingState());
 assert.equal(await board.innerText(),'','Old room state is not shown in local mode');
 await board.click();
 assert.equal(await board.innerText(),'X','Local game remains playable');
 await setAdult(true);
 await privateMode.waitFor({state:'attached'});
 assert.equal(await mode.inputValue(),'local');
 assert.equal(await board.innerText(),'X');
 assert.deepEqual(await evidence(),[{closed:1,sent:[]},{closed:1,sent:['join']}],'Restoring eligibility does not reconnect');
 await setAdult(false);
 await privateMode.waitFor({state:'detached'});
 assert.equal(await board.innerText(),'X','Changing eligibility does not reset an already-local game');
 assert.deepEqual(await storage(),beforeStorage,'No room data was persisted');
 await page.getByRole('button',{name:'Schoolday World',exact:true}).click();
 assert.equal(await privateMode.count(),0);
 await start();
 await page.evaluate(()=>window.worldFrame({}));
 await page.getByText('Both players connected',{exact:true}).waitFor();
 await page.evaluate(()=>window.worldFrame({chat:'synthetic'}));
 await page.getByText('Invalid server response',{exact:true}).waitFor();
 assert.deepEqual((await evidence()).at(-1),{closed:1,sent:['join']});
 await revoke();
 assert.deepEqual(await storage(),beforeStorage);
 assert.deepEqual(errors,[]);
 assert.equal(egress,0,'Local fixture must not attempt external requests');
 console.log('Games eligibility: initial local play, pending/connect revocation cleanup, stale callbacks and local restoration passed; no external requests.');
}finally{
 try{await browser?.close();}finally{await server.close();}
}
