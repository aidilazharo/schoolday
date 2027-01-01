// Real room component, synthetic poll requests and a clock-controlled race.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-room-poll.html',entry='/__sd-room-poll.mjs',moduleId='\0sd-room-poll';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-room-poll',
  configureServer(vite){vite.middlewares.use(html,(_req,res)=>{
   res.setHeader('Content-Type','text/html');res.end('<!doctype html><div id="root"></div><script type="module" src="'+entry+'"></script>');
  })},
  resolveId(id){if(id===entry)return moduleId},
  load(id){if(id===moduleId)return `
   import {createElement} from 'react';
   import {createRoot} from 'react-dom/client';
   import {InstitutionRoomThread} from '/src/InstitutionRooms.tsx';
   const id='00000000-0000-4000-8000-000000000099',root='/v1/rooms/fixture-room';
   let reads=0,selected=[],release,fail=false;
   const writes=[];
   window.fixturePoll={reads:()=>reads,pending:()=>Boolean(release),release:()=>release(),writes,failNextRead:()=>{fail=true}};
   async function request(path,body,token){
    if(token!=='fixture-session')throw Error('Unexpected session');
    if(path.startsWith(root+'/messages?'))return {messages:[{id,senderName:'Synthetic Member',own:true,text:'Poll: Project day?',created:1}],nextBefore:null};
    if(path===root+'/photos')return {photos:[]};
    if(path===root+'/polls'){
     const count=++reads,choice=selected;
     const snapshot={polls:[{id,question:'Project day?',kind:'poll',anonymous:true,totalVotes:choice.length,multiple:false,
      options:['Monday','Tuesday'],selected:choice,counts:[Number(choice.includes(0)),Number(choice.includes(1))],closed:false}]};
     if(count===2)await new Promise(resolve=>{release=()=>{release=null;resolve()}});
     if(fail){fail=false;throw Error('Fixture poll list unavailable')}
     return snapshot;
    }
    if(path===root+'/polls/'+id+'/vote'){
     writes.push(body);selected=body.choices;return {ok:true};
    }
    throw Error('Unexpected route '+path);
   }
   const room={id:'fixture-room',name:'Project Group',kind:'class',institutionId:'fixture-school',institutionName:'Synthetic School',institutionKind:'school',role:'student',canPost:true};
   createRoot(document.getElementById('root')).render(createElement(InstitutionRoomThread,{room,token:'fixture-session',account:'fixture-account',request,onChat:async()=>{}}));
  `;}
 }]
});
let browser;
try{
 await server.listen();
 const url=new URL(html,server.resolvedUrls.local[0]);
 browser=await chromium.launch(process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE?{executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE}:{});
 const page=await browser.newPage({serviceWorkers:'block'});
 await page.route('**/*',route=>new URL(route.request().url()).origin===url.origin?route.continue():route.abort());
 await page.clock.install();
 await page.goto(url.href);
 await page.getByRole('button',{name:'Monday · 0',exact:true}).waitFor();
 await page.clock.fastForward(8100);
 await page.waitForFunction(()=>window.fixturePoll.pending());
 await page.getByRole('button',{name:'Monday · 0',exact:true}).click();
 const saved=page.getByRole('button',{name:'✓ Monday · 1',exact:true});
 await saved.waitFor();
 await page.evaluate(async()=>{
  window.fixturePoll.release();
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 });
 assert.equal(await saved.count(),1,'An older poll list must not overwrite the saved selection');
 assert.deepEqual(await page.evaluate(()=>window.fixturePoll.writes),[{choices:[0],quiz:false,visible:false}]);

 await page.evaluate(()=>window.fixturePoll.failNextRead());
 await page.getByRole('button',{name:'Tuesday · 0',exact:true}).click();
 await page.getByRole('status').filter({hasText:'Vote saved. Poll results are temporarily unavailable.'}).waitFor({timeout:3000});
 assert.equal(await page.getByRole('button',{name:/Monday|Tuesday/}).count(),0,'Do not offer a stale vote target after refresh fails');
 await page.clock.fastForward(8100);
 await page.getByRole('button',{name:'✓ Tuesday · 1',exact:true}).waitFor();
 assert.equal(await page.getByRole('status').filter({hasText:'Vote saved. Poll results are temporarily unavailable.'}).count(),0);
 assert.deepEqual(await page.evaluate(()=>window.fixturePoll.writes),[
  {choices:[0],quiz:false,visible:false},{choices:[1],quiz:false,visible:false}
 ]);
 console.log('Room polls: stale list ignored and failed post-vote read recovers without repeating a successful vote.');
}finally{
 await browser?.close();
 await server.close();
}
