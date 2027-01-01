// Actual room thread and header, with synthetic data only.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';
const html='/__sd-privacy.html',entry='/__sd-privacy.mjs',moduleId='\0sd-privacy';
const server=await createServer({mode:'pilot',configFile:false,server:{host:'127.0.0.1',port:0,hmr:false},
 plugins:[{name:'room-privacy-fixture',configureServer(v){v.middlewares.use(html,(_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><div id="root"></div><script type="module" src="'+entry+'"></script>')})},
 resolveId(id){if(id===entry)return moduleId},load(id){if(id===moduleId)return `
 import {createElement as h} from 'react';
 import {createRoot} from 'react-dom/client';
 import {ChatHeaderActions} from '/src/ChatChrome.tsx';
 import {InstitutionRoomThread,RoomPrivacyInfo} from '/src/InstitutionRooms.tsx';
 const privateMode=new URL(location.href).searchParams.has('private');
 const room={id:'fictional-room',name:'Room',role:'student',canPost:true,institutionName:'School'};
 window.writes=[];
 async function request(path,body){
   if(body)window.writes.push(path);
   if(path.includes('/messages?'))return {messages:[{id:'m1',senderName:'Fixture',text:'Example message',created:1,own:false}]};
   if(path.endsWith('/polls'))return {polls:[]};if(path.endsWith('/photos'))return {photos:[]};throw Error('Unexpected');
 }
 createRoot(document.getElementById('root')).render(h('main',null,h(ChatHeaderActions,null,privateMode?null:h(RoomPrivacyInfo)),privateMode?null:h(InstitutionRoomThread,{room,token:'fixture-token',account:'fixture-account',request,onChat:async()=>{}})));
 `}}]});
let browser;
try{
 await server.listen();
 const url=new URL(html,server.resolvedUrls.local[0]);
 browser=await chromium.launch({executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined});
 const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
 await page.route('**/*',r=>new URL(r.request().url()).origin===url.origin?r.continue():r.abort());
 await page.goto(url.href);
 await page.getByText('Example message',{exact:true}).waitFor();
 const notice=page.getByText(/Not end-to-end encrypted/);
 assert.equal(await notice.count(),0);
 await page.getByRole('button',{name:'Chat menu'}).click();
 assert.equal(await notice.isVisible(),false);
 await page.getByRole('button',{name:'Room privacy'}).click();
 const dialog=page.getByRole('dialog',{name:'Room privacy'});
 await dialog.waitFor();
 assert.ok(await dialog.getByText('Institution room · Visible to authorized members and service administrators. Not end-to-end encrypted.',{exact:true}).isVisible());
 await dialog.getByRole('button',{name:'Close',exact:true}).click();
 assert.equal(await notice.isVisible(),false);
 assert.ok(await page.getByText('Example message',{exact:true}).isVisible());
 assert.deepEqual(await page.evaluate(()=>window.writes),[]);
 await page.getByRole('button',{name:'Room privacy'}).click();
 await page.keyboard.press('Escape');
 assert.equal(await dialog.isVisible(),false);
 await page.goto(url.href+'?private=1');
 await page.getByRole('button',{name:'Chat menu'}).click();
 assert.equal(await page.getByRole('button',{name:'Room privacy'}).count(),0);
 console.log('Room privacy: timeline clear, accurate disclosure on demand, close/Escape, private chat isolated, no network writes.');
}finally{await browser?.close();await server.close()}
