// Synthetic private document link; the storage hostname is blocked by Playwright.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-document.html',entry='/__sd-document.mjs',moduleId='\0sd-document';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-private-document',
  configureServer(vite){vite.middlewares.use(html,(_req,res)=>{
   res.setHeader('Content-Type','text/html');res.end('<!doctype html><div id="root"></div><script type="module" src="'+entry+'"></script>');
  })},
  resolveId(id){if(id===entry)return moduleId},
  load(id){if(id===moduleId)return `
   import {createElement} from 'react';
   import {createRoot} from 'react-dom/client';
   import {InstitutionRoomThread} from '/src/InstitutionRooms.tsx';
   const root='/v1/rooms/synthetic-room',id='00000000-0000-4000-8000-000000000010';
   let links=0;
   window.documentLinkRequests=()=>links;
   async function request(path,body,token){
    if(token!=='fixture-session'||body)throw Error('Unexpected fixture request');
    if(path.startsWith(root+'/messages?'))return {messages:[{id,senderName:'Synthetic Member',own:true,text:'Handout',created:1}],nextBefore:null};
    if(path===root+'/photos')return {photos:[{id,contentType:'application/pdf'}]};
    if(path===root+'/polls')return {polls:[]};
    if(path===root+'/photos/'+id){links++;return {url:'https://fixture.digitaloceanspaces.com/private-'+links+'.pdf',expiresIn:60}}
    throw Error('Unexpected route');
   }
   const room={id:'synthetic-room',name:'Synthetic room',kind:'class',institutionId:'fixture-school',institutionName:'Synthetic School',institutionKind:'school',role:'student',canPost:true};
   createRoot(document.getElementById('root')).render(createElement(InstitutionRoomThread,{room,token:'fixture-session',account:'fixture-account',request,onChat:async()=>{}}));
  `;}
 }]
});
let browser;
try{
 await server.listen();
 const url=new URL(html,server.resolvedUrls.local[0]);
 browser=await chromium.launch(process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE?{executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE}:{});
 const context=await browser.newContext({serviceWorkers:'block'});
 const external=[];
 await context.route('**/*',route=>{
  if(new URL(route.request().url()).origin===url.origin)return route.continue();
  external.push(route.request().url());return route.abort();
 });
 const page=await context.newPage();
 await page.clock.install();
 await page.goto(url.href);
 const open=page.getByRole('button',{name:'Open document',exact:true});
 const link=page.getByRole('link',{name:'Download document',exact:true});
 await open.click();
 await link.waitFor();
 assert.match((await link.getAttribute('href'))??'',/private-1\.pdf$/);
 await page.clock.fastForward(60_100);
 await link.waitFor({state:'detached',timeout:2500});
 await page.getByText('Document link expired. Open it again for a new link.',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.documentLinkRequests()),1,'Expiration does not request another link automatically');
 await open.click();
 await link.waitFor();
 assert.match((await link.getAttribute('href'))??'',/private-2\.pdf$/);
 assert.equal(await page.evaluate(()=>window.documentLinkRequests()),2);
 const future=await page.evaluate(()=>Date.now()+61_000);
 await page.clock.setSystemTime(future);
 const cancelled=await link.evaluate(element=>!element.dispatchEvent(new MouseEvent('click',{cancelable:true,bubbles:true})));
 assert.equal(cancelled,true,'A click must still reject an expired link if the timer has not run');
 await link.waitFor({state:'detached'});
 assert.equal(await page.evaluate(()=>window.documentLinkRequests()),2,'An expired click never opens or silently refreshes the link');
 assert.deepEqual(external,[]);
 console.log('Private document links expire locally; an explicit retry obtains a new link.');
}finally{
 await browser?.close();
 await server.close();
}
