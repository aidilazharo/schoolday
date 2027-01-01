// Synthetic room message acknowledgement and two delayed refresh outcomes.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-room-ack.html',entry='/__sd-room-ack.mjs',moduleId='\0sd-room-ack';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-room-ack',
  configureServer(vite){vite.middlewares.use(html,(_req,res)=>{
   res.setHeader('Content-Type','text/html');res.end('<!doctype html><div id="root"></div><script type="module" src="'+entry+'"></script>');
  })},
  resolveId(id){if(id===entry)return moduleId},
  load(id){if(id===moduleId)return `
   import {createElement} from 'react';
   import {createRoot} from 'react-dom/client';
   import {InstitutionRoomThread} from '/src/InstitutionRooms.tsx';
   const root='/v1/rooms/fictional-room',mode=new URL(location.href).searchParams.get('mode');
   let reads=0,release;
   const writes=[],messages=[];
   window.fixtureAck={pending:()=>Boolean(release),release:()=>release(),writes};
   async function request(path,body,token,account){
    if(token!=='fixture-session'||account!=='fixture-account')throw Error('Unexpected session or account');
    if(path.startsWith(root+'/messages?')){
     const count=++reads,rows=messages.slice();
     if(count===2){
      await new Promise(resolve=>{release=()=>{release=null;resolve()}});
      if(mode==='failure')throw Error('Delayed read failure');
     }
     return {messages:rows,nextBefore:null,messageActions:false};
    }
    if(path===root+'/messages'&&body){
     writes.push(body);
     if(!messages.some(m=>m.id===body.id))messages.push({id:body.id,senderName:'Synthetic Member',own:true,text:body.text,created:1});
     return {ok:true};
    }
    if(path===root+'/polls')return {polls:[]};
    if(path===root+'/photos')return {photos:[]};
    throw Error('Unexpected route '+path);
   }
   const room={id:'fictional-room',name:'Fictional Room',kind:'class',institutionId:'fixture-school',institutionName:'Synthetic School',institutionKind:'school',role:'student',canPost:true};
   createRoot(document.getElementById('root')).render(createElement(InstitutionRoomThread,{room,token:'fixture-session',account:'fixture-account',request,onChat:async()=>{}}));
  `;}
 }]
});
let browser;
try{
 await server.listen();
 const url=new URL(html,server.resolvedUrls.local[0]);
 browser=await chromium.launch(process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE?{executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE}:{});
 for(const mode of ['stale-page','failure']){
  const page=await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*',route=>new URL(route.request().url()).origin===url.origin?route.continue():route.abort());
  await page.clock.install();
  const fixture=new URL(url);
  fixture.searchParams.set('mode',mode);
  await page.goto(fixture.href);
  await page.getByText('No messages yet.',{exact:true}).waitFor();
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.waitForFunction(()=>window.fixtureAck.pending());
  const input=page.getByRole('textbox',{name:'Room message'});
  await input.fill('Synthetic acknowledged message');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  const sent=page.getByText('Synthetic acknowledged message',{exact:true});
  await sent.waitFor();
  assert.equal(await input.inputValue(),'');
  await page.evaluate(async()=>{
   window.fixtureAck.release();
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  assert.equal(await sent.count(),1,mode+' must not hide the acknowledged message');
  assert.equal(await input.isEnabled(),true);
  assert.equal(await page.getByText('Room unavailable. Check access or connection.').count(),0);
  const writes=await page.evaluate(()=>window.fixtureAck.writes);
  assert.equal(writes.length,1);
  assert.equal(writes[0].text,'Synthetic acknowledged message');
  await page.close();
 }
 console.log('Room acknowledgements: account binding, immediate reconnect refresh, and delayed older pages or errors cannot hide an already confirmed message.');
}finally{
 await browser?.close();
 await server.close();
}
