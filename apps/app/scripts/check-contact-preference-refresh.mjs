// Synthetic contact preference and lookup data only. No address book or API calls.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-contact.html',entry='/__sd-contact.mjs',id='\0sd-contact';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-contact-preferences',
  configureServer(vite){vite.middlewares.use(html,(_req,res)=>{
   res.setHeader('Content-Type','text/html');res.end('<!doctype html><div id="root"></div><script type="module" src="'+entry+'"></script>');
  })},
  resolveId(url){if(url===entry)return id},
  load(url){if(url===id)return `
   import {createElement} from 'react';import {createRoot} from 'react-dom/client';
   import {LiveConnect} from '/src/LiveConnect.tsx';
   let reads=0,discoverable=false,hold,failNext=false;
   const writes=[];
   window.fixtureContacts={writes,waiting:()=>Boolean(hold),release:()=>hold(),failNext:()=>{failNext=true}};
   async function request(path,body,token){
    if(token!=='fixture-contact-session')throw Error('Unexpected session');
    if(path==='/v1/auth/me/connect/contacts'&&!body){
     const read=++reads;
     const current={canInvite:true,discoverable,contacts:[{id:'fixture-contact',outgoing:true,status:'accepted',name:'Fictional Friend'}]};
     if(read===2)await new Promise(resolve=>{hold=()=>{hold=null;resolve()}});
     if(failNext){failNext=false;throw Error('Contacts temporarily unavailable.')}
     return current;
    }
    if(path==='/v1/auth/me/connect/preferences'&&typeof body?.discoverable==='boolean'){
     writes.push(body);discoverable=body.discoverable;return {ok:true};
    }
    if(path==='/v1/auth/me/connect/invite'){writes.push(body);return {ok:true}}
    throw Error('Unexpected request '+path);
   }
   createRoot(document.getElementById('root')).render(createElement(LiveConnect,{mode:'contacts',token:'fixture-contact-session',request,onBack:()=>{}}));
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
 await page.addInitScript(()=>Object.defineProperty(navigator,'contacts',{value:{
  select:async(fields,options)=>{
   window.selection={fields,options};
   return window.fixtureSelection;
  }
 }}));
 await page.goto(url.href);
 const option=page.getByRole('checkbox',{name:'Allow contact invitations by email'});
 await option.waitFor();
 assert.equal(await option.isChecked(),false);
 await page.getByLabel('Member email',{exact:true}).fill('draft-only@example.invalid');
 await page.getByLabel('Search contacts',{exact:true}).fill('Fictional');
 await page.clock.fastForward(31000);
 await page.waitForFunction(()=>window.fixtureContacts.waiting());
 await option.click();
 await page.getByRole('status').filter({hasText:'Saved.'}).waitFor();
 assert.equal(await option.isChecked(),true);
 await page.evaluate(async()=>{
  window.fixtureContacts.release();
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 });
 assert.equal(await option.isChecked(),true,'Pre-save contact results may not undo a confirmed preference');

 await page.evaluate(()=>window.fixtureContacts.failNext());
 await option.click();
 await page.getByRole('alert').filter({hasText:'Contacts temporarily unavailable.'}).waitFor({timeout:3000});
 await page.getByRole('status').filter({hasText:'Saved.'}).waitFor();
 assert.equal(await option.count(),0,'Unverified contact status must not offer a toggle');
 await page.getByRole('button',{name:'Retry refresh',exact:true}).click();
 await option.waitFor();
 assert.equal(await option.isChecked(),false);
 assert.equal(await page.getByLabel('Member email',{exact:true}).inputValue(),'draft-only@example.invalid');
 assert.equal(await page.getByLabel('Search contacts',{exact:true}).inputValue(),'Fictional');
 assert.deepEqual(await page.evaluate(()=>window.fixtureContacts.writes),[{discoverable:true},{discoverable:false}]);
 const choose=page.getByRole('button',{name:'Choose one email'});
 const email=page.getByLabel('Member email',{exact:true});
 await page.evaluate(()=>{window.fixtureSelection=[{email:['first@example.invalid','second@example.invalid']}]});
 await choose.click();
 await page.getByText('Enter one member email manually.').waitFor();
 assert.equal(await email.inputValue(),'draft-only@example.invalid');
 await page.evaluate(()=>{window.fixtureSelection=[{email:['selected@example.invalid'],name:['Private'],tel:['123']}]});
 await choose.click();
 await page.waitForFunction(()=>document.querySelector('input[type=email]').value==='selected@example.invalid');
 assert.deepEqual(await page.evaluate(()=>window.selection),{fields:['email'],options:{multiple:false}});
 assert.equal(await page.evaluate(()=>window.fixtureContacts.writes.length),2);
 await page.getByRole('button',{name:'Send request'}).click();
 await page.getByText(/Request submitted/).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.fixtureContacts.writes.slice(2)),[{email:'selected@example.invalid'}]);
 console.log('Contact settings: delayed lists cannot revert saved discoverability and failed refresh does not resend an opt-out.');
}finally{
 await browser?.close();
 await server.close();
}
