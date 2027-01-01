// Synthetic room safety interaction through the production thread.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-room-safety.html',entry='/__sd-room-safety.mjs',moduleId='\0sd-room-safety';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-room-safety',
  configureServer(vite){vite.middlewares.use(html,(_req,res)=>{
   res.setHeader('Content-Type','text/html');res.end('<!doctype html><div id="root"></div><script type="module" src="'+entry+'"></script>');
  })},
  resolveId(id){if(id===entry)return moduleId},
  load(id){if(id===moduleId)return `
   import {createElement} from 'react';
   import {createRoot} from 'react-dom/client';
   import {InstitutionRoomThread} from '/src/InstitutionRooms.tsx';
   const root='/v1/rooms/fictional-room',mode=new URL(location.href).searchParams.get('mode');
   window.writes=[];
   const message={id:'m1',senderName:'Member',text:'Example text',created:1,own:false};
   const report={id:'r1',created:1,reason:'safety',outcome:'dismissed'};
   async function request(path,body,token){
    if(token!=='fixture-session'||!path.startsWith(root+'/'))throw Error();
    const route=path.slice(root.length);
    if(body)window.writes.push([route,body]);
    if(route.startsWith('/messages?'))return {messages:[message,{...message,id:'m2',own:true}]};
    if(route==='/messages/m1/profile')return {profile:{fullName:'Member',publicProfile:true}};
    if(route==='/messages/m1/friend')return {state:body?'unavailable':'none'};
    if(route==='/messages/m1/report')return {reported:true};
    if(route==='/moderation/my-reports')return {reports:[report,{...report,id:'r2',appealed:true,appealOutcome:'upheld'}]};
    if(route==='/moderation/my-reports/r1/appeal')return {appealed:true};
    if(route==='/moderation/reports')return {reports:[{...report,text:'Review this',outcome:null}]};
    if(route==='/moderation/appeals')return {appeals:[{reportId:'r2',text:'Review appeal',reason:'other',created:1}]};
    if(route.endsWith('/decision'))return {recorded:true};
    if(route==='/polls')return {polls:[]};
    if(route==='/photos')return {photos:[]};
    throw Error();
   }
   const room={id:'fictional-room',name:'Room',role:mode,canPost:true,institutionName:'School'};
   createRoot(document.getElementById('root')).render(createElement(InstitutionRoomThread,{room,token:'fixture-session',account:'fixture-account',request,onChat:async()=>{}}));
  `;}
 }]
});
let browser;
try{
 await server.listen();
 const url=new URL(html,server.resolvedUrls.local[0]);
 browser=await chromium.launch({executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined});
 for(const role of ['student','administrator']){
  const page=await browser.newPage({serviceWorkers:'block'});
  page.setDefaultTimeout(6000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort());
  await page.goto(url+'?mode='+role);
  const button=name=>page.getByRole('button',{name,exact:true});
  const click=name=>button(name).click();
  const recorded=()=>page.getByText('Recorded. Open the queue to refresh.').waitFor();
  await click('Room safety');
  assert.equal(await button('Report message').count(),1);
  if(role==='student'){
   assert.equal(await button('Review reports').count(),0);
   page.once('dialog',d=>d.dismiss());
   await click('Report message');
   assert.deepEqual(await page.evaluate(()=>window.writes),[]);
   page.on('dialog',d=>d.accept());
   await click('Report message');await recorded();
   await click('My reports');await page.getByText('Appeal: upheld').waitFor();
   assert.equal(await button('Appeal decision').count(),1);
   await page.getByLabel('Appeal reason').selectOption('safety_context');
   await click('Appeal decision');await recorded();await click('Close');
   await click('Open public profile of Member');await click('Block');
   await page.getByText('Friend requests unavailable for this account.').waitFor();
   assert.deepEqual(await page.evaluate(()=>window.writes),[
    ['/messages/m1/report',{reason:'safety'}],['/moderation/my-reports/r1/appeal',{reason:'safety_context'}],['/messages/m1/friend',{action:'block'}]]);
  }else{
   page.on('dialog',d=>d.accept());
   await click('Review reports');await click('Dismiss');await recorded();
   await click('Review appeals');await click('Uphold');await recorded();
   assert.deepEqual(await page.evaluate(()=>window.writes),[
    ['/moderation/reports/r1/decision',{outcome:'dismissed'}],['/moderation/appeals/r2/decision',{outcome:'upheld'}]]);
  }
  await page.close();
 }
 console.log('Room safety: report, cancellation, dismissed-only appeal, profile block, role gating and both decisions passed.');
}finally{await browser?.close();await server.close()}
