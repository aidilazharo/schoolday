import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const fixture=await mkdtemp(join(process.cwd(),'.chat-fixture-'));
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0}, optimizeDeps:{include:['react','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']}});
let browser;
try{
 await writeFile(join(fixture,'entry.mjs'),`
 import {createElement} from 'react';
 import {createRoot} from 'react-dom/client';
 import {PrivateChatWindow} from '../src/PrivateChatWindow.tsx';
 import {InstitutionRoomList,InstitutionRoomThread} from '../src/InstitutionRooms.tsx';
 import {institutionLogos} from '../src/logoData.ts';
 window.expectedCyberjayaCrest=institutionLogos.sk;
 const mount=createRoot(document.getElementById('root'));
 const current=Array.from({length:50},(_,i)=>({id:'message-'+i,own:false,text:'Current fixture '+i}));
 const buffered=Array.from({length:500},(_,i)=>({id:'buffered-'+i,own:false,text:'Buffered fixture '+i}));
 let requests=0, releaseEarlier;
 window.releaseEarlier=()=>releaseEarlier();
 const earlier=async cursor=>{
   requests++;
   if(cursor==='late-fixture-cursor')return new Promise(resolve=>{
     releaseEarlier=()=>resolve({messages:[{id:'late-1',own:false,text:'Record from the previous account'}],nextBefore:null});
   });
   if(cursor!=='fixture-cursor')throw Error('unexpected cursor');
   return {messages:[{id:'older-1',own:false,text:'Kelas 中文 from an older page'}],nextBefore:null};
 };
 window.fixtureRequests=()=>requests;
 window.showScope=scope=>mount.render(scope===null?null:createElement(PrivateChatWindow,{
   key:scope,
   messages:scope==='old-account:large-chat'?buffered:scope.startsWith('old-account:')?current:[{id:'different',text:'Different active account and chat',own:true}],
   initialCursor:scope==='old-account:chat1'?'fixture-cursor':scope==='old-account:slow-chat'?'late-fixture-cursor':null,loadEarlier:earlier,
 }));
 window.showScope('old-account:chat1');
 window.showNamedRooms=query=>mount.render(createElement(InstitutionRoomList,{
  search:query,selected:'',onSelect:()=>{},
  rooms:[
   {id:'community-uia',name:'Universiti Islam Antarabangsa Malaysia (UIA / UIAM)',institutionId:'my-uia',institutionName:'Universiti Islam Antarabangsa Malaysia',institutionKind:'university',role:'member',canPost:true,logoKey:'um'},
   {id:'community-sma',name:'SEKOLAH MENENGAH AGAMA MAJU',institutionId:'school',institutionName:'SEKOLAH MENENGAH AGAMA MAJU',institutionKind:'school',role:'member',canPost:true,logoKey:null},
   {id:'class-1',name:'Year 1 Science',institutionId:'my-sk-cyberjaya',institutionName:'SEKOLAH KEBANGSAAN Cyberjaya',institutionKind:'school',role:'member',canPost:true,logoKey:'smk'},
  ],
 }));
 const roomRows=Array.from({length:100},(_,i)=>({id:'room-'+i,own:true,text:'Institution fixture '+i,senderName:'Fixture sender',created:1700000000000+i}));
 let moderated=false,revoked=false;
 window.moderateRoom=()=>{moderated=true};
 window.revokeRoom=()=>{revoked=true};
 const request=async (path,body)=>{
   const url=new URL(path,'http://fixture.invalid');
   if(url.pathname.endsWith('/history-search')){
    if(revoked)throw Error('Room access revoked');
    if(!body?.query)throw Error('Search must submit a body');
    return {messages:roomRows.filter(row=>row.text===body.query&&(!moderated||row.id!=='room-12')),messageActions:false,nextBefore:null};
   }
   if(url.pathname.endsWith('/messages')){
    if(revoked)throw Error('Room access revoked');
    if(url.searchParams.has('before')){
      if(url.searchParams.get('before')!=='room-page-boundary')throw Error('Wrong room cursor');
      return {messages:roomRows.slice(0,50).filter(row=>!moderated||row.id!=='room-12'),messageActions:false,nextBefore:null};
    }
    return {messages:roomRows.slice(50),messageActions:false,nextBefore:'room-page-boundary'};
   }
   return url.pathname.endsWith('/photos')?{photos:[]}:url.pathname.endsWith('/polls')?{polls:[]}:{};
 };
 window.showRoom=()=>mount.render(createElement(InstitutionRoomThread,{
   key:'room-only',room:{id:'fixture-room',name:'Fixture room',kind:'class',institutionId:'fixture-school',institutionName:'Fixture school',institutionKind:'school',logoKey:null,role:'student',canPost:false},token:'fixture-token',account:'fixture-account',request,onChat:async()=>{},
 }));
 `);
 await server.listen();
 const origin=server.resolvedUrls.local[0];
 browser=await chromium.launch(process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE?{executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE}:{});
 const context=await browser.newContext({serviceWorkers:'block'});
 const external=[];
 await context.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.href===origin)return route.fulfill({contentType:'text/html',body:`<div id="root"></div><script type="module" src="/${basename(fixture)}/entry.mjs"></script>`});
  if(url.origin===new URL(origin).origin)return route.continue();
  external.push(url.origin);return route.abort();
 });
 const page=await context.newPage();
 await page.goto(origin);
 await page.getByText('Current fixture 49',{exact:true}).waitFor();
 await page.evaluate(()=>window.showNamedRooms('IIUM'));
 await page.getByText('UNIVERSITI ISLAM ANTARABANGSA MALAYSIA',{exact:true}).waitFor();
 assert.equal(await page.locator('.live-chat-row').count(),1);
 assert.equal(await page.locator('.group-avatar img').count(),0);
 assert.equal(await page.locator('.group-avatar').textContent(),'U');
 await page.evaluate(()=>window.showNamedRooms('SMA MAJU'));
 await page.getByText('SMA MAJU',{exact:true}).waitFor();
 assert.equal(await page.locator('.live-chat-row').count(),1);
 assert.equal(await page.locator('.group-avatar img').count(),0);
 assert.equal(await page.locator('.group-avatar').textContent(),'S');
 await page.evaluate(()=>window.showNamedRooms('SK Cyberjaya'));
 await page.getByText('Year 1 Science',{exact:true}).waitFor();
 assert.equal(await page.locator('.group-avatar img').getAttribute('src'),await page.evaluate(()=>window.expectedCyberjayaCrest));
 assert.equal(await page.locator('.live-chat-row').count(),1);
 await page.evaluate(()=>window.showScope('old-account:chat1'));
 await page.getByText('Current fixture 49',{exact:true}).waitFor();
 assert.equal(await page.locator('.live-chat-bubble').count(),50);
 const search=page.getByRole('searchbox',{name:'Search loaded messages'});
 await search.fill('kelas 中文');
 await page.getByText('No matches in loaded messages',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.fixtureRequests()),0);
 await page.getByRole('button',{name:'Load older messages',exact:true}).click();
 await page.getByText('Kelas 中文 from an older page',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.fixtureRequests()),1);
 assert.equal(await page.locator('.live-chat-bubble').count(),1);
 await search.fill('');
 await page.getByText('Current fixture 49',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Older messages',exact:true}).click();
 await page.getByText('Kelas 中文 from an older page',{exact:true}).waitFor();
 assert.equal(await page.locator('.live-chat-bubble').count(),1);
 await search.fill('kelas 中文');
 await page.evaluate(()=>window.showScope('different-account:chat2'));
 await page.getByText('Different active account and chat',{exact:true}).waitFor();
 assert.equal(await search.inputValue(),'');
 assert.equal(await page.getByText('Kelas 中文 from an older page',{exact:true}).count(),0);
 // Resolve an older-history request only after both account and conversation
 // have switched. Its plaintext and cursor must stay out of the new window.
 await page.evaluate(()=>window.showScope('old-account:slow-chat'));
 await page.getByText('Current fixture 49',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Load older messages',exact:true}).click();
 await page.getByRole('button',{name:'Loading older messages…',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.fixtureRequests()),2);
 await page.evaluate(()=>window.showScope('different-account:chat3'));
 await page.getByText('Different active account and chat',{exact:true}).waitFor();
 await page.evaluate(async()=>{window.releaseEarlier();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))});
 assert.equal(await page.locator('.live-chat-bubble').count(),1);
 assert.equal(await page.getByText('Record from the previous account',{exact:true}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Load older messages',exact:true}).count(),0);
 // Measure the rendered DOM, not the fixture input: only 50 of 500
 // buffered records are mounted on either page, without another fetch.
 await page.evaluate(()=>window.showScope('old-account:large-chat'));
 await page.getByText('Buffered fixture 499',{exact:true}).waitFor();
 assert.equal(await page.locator('.live-chat-bubble').count(),50);
 await page.getByRole('button',{name:'Older messages',exact:true}).click();
 await page.getByText('Buffered fixture 449',{exact:true}).waitFor();
 assert.equal(await page.locator('.live-chat-bubble').count(),50);
 assert.equal(await page.evaluate(()=>window.fixtureRequests()),2);
 await page.evaluate(()=>window.showScope(null));
 await search.waitFor({state:'detached'});
 assert.equal(await page.locator('.live-chat-bubble').count(),0);
 await page.clock.install();
 await page.evaluate(()=>window.showRoom());
 await page.getByText('Institution fixture 99',{exact:true}).waitFor();
 assert.equal(await page.locator('.schoolday-message-entry').count(),50);
 await page.getByRole('button',{name:'Load older room messages',exact:true}).click();
 await page.getByText('Institution fixture 0',{exact:true}).waitFor();
 assert.equal(await page.locator('.schoolday-message-entry').count(),50);
 await page.getByRole('searchbox',{name:'Search recent messages'}).fill('fixture 12');
 await page.getByText('Institution fixture 12',{exact:true}).waitFor();
 assert.equal(await page.locator('.schoolday-message-entry').count(),1);
 await page.evaluate(()=>window.moderateRoom());
 await page.clock.fastForward(8100);
 await page.getByText('No matching recent messages.',{exact:true}).waitFor();
 assert.equal(await page.locator('.schoolday-message-entry').count(),0);
 await page.getByRole('searchbox',{name:'Search recent messages'}).fill('');
 await page.getByText('Institution fixture 13',{exact:true}).waitFor();
 await page.getByRole('searchbox',{name:'Search recent messages'}).fill('Institution fixture 85');
 await page.getByRole('button',{name:'Search entire room',exact:true}).click();
 await page.getByText('Institution fixture 85',{exact:true}).waitFor();
 assert.equal(await page.locator('.schoolday-message-entry').count(),1);
 await page.evaluate(()=>window.revokeRoom());
 await page.clock.fastForward(8100);
 await page.getByText('Room unavailable. Check access or connection.',{exact:true}).waitFor();
 assert.equal(await page.locator('.schoolday-message-entry').count(),0);
 await page.clock.resume();
 assert.deepEqual(external,[]);
 console.log('Local Chromium: 50 of 500 buffered chat records rendered; paging, local search, account-switch isolation, delayed results, room search and revocation passed.');
}finally{
 await browser?.close();
 await server.close();
 await rm(fixture,{recursive:true,force:true});
}
