// Real room composer, with loopback fixtures and an in-memory committed poll.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-poll-create-retry.html',entry='/__sd-poll-create-retry.mjs',moduleId='\0sd-poll-create-retry';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-poll-create-retry',
  configureServer(vite){vite.middlewares.use(html,(_req,res)=>{
   res.setHeader('Content-Type','text/html');res.end('<!doctype html><div id="root"></div><script type="module" src="'+entry+'"></script>');
  })},
  resolveId(id){if(id===entry)return moduleId},
  load(id){if(id===moduleId)return `
   import {createElement} from 'react';
   import {createRoot} from 'react-dom/client';
   import {InstitutionRoomThread} from '/src/InstitutionRooms.tsx';

   const root='/v1/rooms/fixture-room';
   const writes=[],rows=new Map();
   let release,reads=0;
   window.fixtureRetry={writes,rows:()=>rows.size,ready:()=>reads>0,rejectFirst:()=>release()};
   async function request(path,body,token){
    if(token!=='fixture-session')throw Error('Unexpected session');
    if(path.startsWith(root+'/messages?'))return {messages:[...rows.values()].map(p=>({
     id:p.id,senderName:'Synthetic Member',own:true,text:'Poll: '+p.question,created:1,
    })),nextBefore:null};
    if(path===root+'/photos'||path===root+'/media')return {photos:[],media:[]};
    if(path===root+'/polls'&&body===undefined){
     reads++;
     return {polls:[...rows.values()].map(p=>({...p,kind:'poll',closed:p.ends!==null&&p.ends<=Date.now(),
      counts:p.options.map(()=>0),selected:[],totalVotes:0})),features:{namedPolls:true,quizzes:true}};
    }
    if(path===root+'/polls'&&body){
     const snapshot=JSON.parse(JSON.stringify(body));writes.push(snapshot);
     const prior=rows.get(snapshot.id);
     if(prior){
      if(JSON.stringify(prior)!==JSON.stringify(snapshot))throw Error('Poll ID conflict');
      return {ok:true};
     }
     if(snapshot.ends!==null&&snapshot.ends<=Date.now())throw Error('New poll expired');
     rows.set(snapshot.id,snapshot);
     return await new Promise((_,reject)=>{release=()=>reject(Error('Synthetic response lost after commit'))});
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
 const page=await browser.newPage({timezoneId:'UTC',serviceWorkers:'block'});
 const outbound=[];
 await page.route('**/*',route=>{
  if(new URL(route.request().url()).origin===url.origin)return route.continue();
  outbound.push(route.request().url());return route.abort();
 });
 await page.clock.install({time:new Date('2026-02-01T00:00:00Z')});
 await page.goto(url.href);
 await page.waitForFunction(()=>window.fixtureRetry?.ready());
 await page.getByRole('button',{name:'Add attachment',exact:true}).click();
 await page.locator('[aria-label="Attachments"]').getByRole('button').filter({has:page.getByText('Poll',{exact:true})}).click();
 const dialog=page.getByRole('dialog',{name:'Create poll'});
 const original=dialog.getByRole('button',{name:'Publish poll',exact:true});
 await dialog.getByLabel('Question',{exact:true}).fill(' Project day? ');
 await dialog.getByLabel('Option 1',{exact:true}).fill(' Monday ');
 await dialog.getByLabel('Option 2',{exact:true}).fill('Tuesday');
 await dialog.getByRole('switch',{name:'Allow multiple answers'}).uncheck();
 await dialog.getByRole('switch',{name:'Anonymous voting'}).check();
 await dialog.getByRole('switch',{name:'Set end time'}).check();
 await dialog.getByLabel('Poll end time',{exact:true}).fill('2026-02-01T00:01');
 await original.evaluate(button=>{button.click();button.click()});
 await page.waitForFunction(()=>window.fixtureRetry.rows()===1);
 assert.equal(await page.evaluate(()=>window.fixtureRetry.writes.length),1,'Rapid clicks do not send a second request');
 assert.equal(await dialog.getByLabel('Question',{exact:true}).isDisabled(),true);
 assert.equal(await dialog.getByRole('button',{name:'Close',exact:true}).isEnabled(),true);
 await page.evaluate(()=>window.fixtureRetry.rejectFirst());
 await dialog.getByRole('alert').filter({hasText:'Poll not confirmed.'}).waitFor();
 const retry=dialog.getByRole('button',{name:'Retry original poll',exact:true});
 assert.equal(await dialog.getByLabel('Option 1',{exact:true}).isDisabled(),true);
 assert.equal(await dialog.getByRole('switch',{name:'Set end time'}).isDisabled(),true);
 await page.clock.setSystemTime(new Date('2026-02-01T00:02:00Z'));
 assert.equal(await page.evaluate(()=>window.fixtureRetry.writes.length),1,'Expiry does not automatically retry');
 assert.equal(await retry.isEnabled(),true);
 await retry.click();
 await dialog.waitFor({state:'detached'});
 const result=await page.evaluate(()=>({writes:window.fixtureRetry.writes,count:window.fixtureRetry.rows()}));
 assert.equal(result.count,1,'One poll is stored');
 assert.equal(result.writes.length,2);
 assert.match(result.writes[0].id,/^[a-f0-9-]{36}$/);
 assert.deepEqual(result.writes[0],{id:result.writes[0].id,question:'Project day?',options:['Monday','Tuesday'],
  multiple:false,anonymous:true,ends:Date.parse('2026-02-01T00:01:00Z')});
 assert.deepEqual(result.writes[1],result.writes[0],'Retry preserves the exact original payload');
 assert.deepEqual(outbound,[],'No traffic leaves the fixture');
 console.log('Room poll creation: a committed poll with a lost response retries exactly once on user action after closing, without a duplicate.');
}finally{
 await browser?.close();
 await server.close();
}
