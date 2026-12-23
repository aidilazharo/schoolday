// Loopback-only synthetic institution group discovery and retry fixture.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__schoolday-group-retry.html',entry='/__schoolday-group-retry.mjs',virtual='\0schoolday-group-retry';
const server=await createServer({
 server:{host:'127.0.0.1',port:0,hmr:false},mode:'pilot',
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-group-retry',
  configureServer(vite){
   vite.middlewares.use(html,(_req,res)=>{
    res.setHeader('Content-Type','text/html');res.end('<!doctype html><div id="root"></div><script type="module" src="'+entry+'"></script>');
   });
  },
  resolveId(id){if(id===entry)return virtual},
  load(id){if(id===virtual)return `
   import {createElement} from 'react';
   import {createRoot} from 'react-dom/client';
   import {InstitutionGroupsPage,InstitutionRoomList} from '/src/InstitutionRooms.tsx';
   const chats=createRoot(document.body.appendChild(document.createElement('aside')));
   const common={institutionName:'Sample School',institutionId:'sample',role:'member',kind:'research'};
   window.showChats=joined=>chats.render(createElement(InstitutionRoomList,{
    rooms:[{...common,id:'community-a',name:'Front Desk'},...(joined?[{...common,id:'subgroup-a',name:'Orbit Lab'}]:[])],
    search:' ReSea ',selected:'',onDiscover:(r,q)=>{window.discovery=[r.id,q];showGroups(r.id,q)},onSelect:r=>window.selectedChat=r.id
   }));
   let loads=0,joined=false;
   const writes=[],opened=[];
   window.groupFixture={loads:()=>loads,writes,opened};
   async function request(path,body,token,account){
    if(account!=='synthetic-account')throw Error('Unexpected account');
    if(path!=='/v1/rooms/community-a/subgroups'||token!=='synthetic-session')throw Error('Unexpected fixture request');
    if(body?.action!=='sync'){writes.push(body);joined=true;return {ok:true}}
    if([1,3].includes(++loads))throw Error('Synthetic list failure');
    const groups=[{id:'synthetic-chemistry',name:'Chemistry Lab',kind:'faculty',session:'2027 Term A',joined,memberCount:3},{id:'other',name:'Art Studio',kind:'club',joined:false}];
    const order=[(joined?'c':'a').repeat(64),'b'.repeat(64)];
    if(loads===5)order.pop();
    if(loads===6)return {schema:1,sessionRemainingMs:90000,order:[order[0]],upserts:[{revision:order[0],group:groups[1]}],tombstones:[],canCreate:false};
    return {schema:1,sessionRemainingMs:loads===8?700:90000,order,upserts:order.flatMap((revision,i)=>body.known.includes(revision)?[]:[{revision,group:groups[i]}]),tombstones:body.known.filter(r=>!order.includes(r)),canCreate:false};
   }
   const groupsRoot=createRoot(document.getElementById('root'));
   function showGroups(roomId,initialSearch){groupsRoot.render(createElement(InstitutionGroupsPage,{
    roomId,initialSearch,request,account:'synthetic-account',token:'synthetic-session',onBack:()=>{},onOpen:async id=>opened.push(id)
   }));}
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
 const retry=page.getByRole('button',{name:'Retry group list',exact:true});
 const error=page.getByRole('alert').filter({hasText:'Unable to load groups.'});
 assert.equal(await page.evaluate(()=>window.groupFixture.loads()),0);
 const search=page.getByRole('searchbox',{name:'Search groups',exact:true});
 await page.evaluate(()=>window.showChats(true));
 const chat=page.locator('aside .live-chat-row');
 await chat.filter({hasText:'Orbit Lab'}).click({timeout:4000});
 assert.equal(await chat.count(),1);
 assert.equal(await page.evaluate(()=>window.selectedChat),'subgroup-a');
 await page.evaluate(()=>window.showChats(false));
 await chat.waitFor({state:'detached',timeout:4000});
 await page.getByRole('button',{name:'Search groups in Sample School'}).click();
 assert.deepEqual(await page.evaluate(()=>window.discovery),['community-a','ReSea']);
 await error.waitFor({timeout:4000});
 assert.equal(await search.inputValue(),'ReSea');
 await search.fill('2027 Term A');
 await retry.click();
 const row=page.locator('.schoolday-group-list').last().locator('.schoolday-group-row');
 await row.getByText('Chemistry Lab',{exact:true}).waitFor();
 assert.equal(await row.count(),1);
 assert.equal(await search.inputValue(),'2027 Term A');
 assert.equal(await error.count(),0);
 await search.fill('');
 await page.getByRole('heading',{name:'Groups to join'}).waitFor();
 assert.equal(await row.count(),2);
 assert.equal(await page.getByText(/3 members/).count(),0);
 await search.fill('FACULTY');
 assert.equal(await row.count(),1);
 assert.equal(await page.evaluate(()=>window.groupFixture.loads()),2);
 await search.fill('2027 Term A');
 await row.getByRole('button',{name:'Join',exact:true}).click();
 await page.getByRole('status').filter({hasText:'Request saved.'}).waitFor();
 await error.waitFor();
 assert.equal(await page.getByText('No matching groups.',{exact:true}).count(),0);
 assert.deepEqual(await page.evaluate(()=>window.groupFixture.writes),[{action:'join',id:'synthetic-chemistry'}]);
 await retry.click();
 await row.getByRole('button',{name:'Open',exact:true}).click();
 assert.equal(await search.inputValue(),'2027 Term A');
 assert.equal(await error.count(),0);
 assert.deepEqual(await page.evaluate(()=>window.groupFixture.opened),['synthetic-chemistry']);
 assert.equal(await page.evaluate(()=>window.groupFixture.loads()),4);
 assert.equal(await page.evaluate(()=>window.groupFixture.writes.length),1);
 await search.fill('Art Studio');
 await row.getByText('Art Studio').waitFor();
 await page.clock.fastForward(60000);
 await page.getByText('No matching groups.',{exact:true}).waitFor();
 assert.equal(await page.getByText('Art Studio',{exact:true}).count(),0);
 await search.fill('Chemistry');
 await row.getByText('Chemistry Lab').waitFor();
 // A contradictory replacement for a retained revision invalidates the entire catalogue.
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await error.waitFor({timeout:4000});
 assert.equal(await row.count(),0);
 await retry.click();
 await row.getByText('Chemistry Lab').waitFor();
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await error.waitFor();
 assert.equal(await page.getByText('Chemistry Lab',{exact:true}).count(),0);
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await row.getByText('Chemistry Lab').waitFor();
 await error.waitFor({timeout:3000});
 assert.equal(await row.count(),0);
 assert.equal(await page.evaluate(()=>window.groupFixture.writes.length),1);
 console.log('Institution group retry: initial failure and failed post-action refresh recover without duplicate writes or losing search.');
}finally{
 await browser?.close();
 await server.close();
}
