// SD-060 internal preview. All places and recipients are fictional.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-location-preview.html',entry='/__sd-location-preview.mjs',id='\0sd-location-preview';
const fixture=[
 "import {createElement} from 'react';",
 "import {createRoot} from 'react-dom/client';",
 "import {LocationSharePreview} from '/scripts/fixtures/location-share/LocationSharePreview.tsx';",
 "const calls=[], pending=new Map(), access={location:0,contacts:0};",
 "Object.defineProperty(navigator,'geolocation',{get(){access.location++;throw Error('No geolocation in fixture');}});",
 "Object.defineProperty(navigator,'contacts',{get(){access.contacts++;throw Error('No contacts in fixture');}});",
 "const share=request=>new Promise((resolve,reject)=>{",
 " calls.push(structuredClone(request)); pending.set(request.id,{resolve,reject});",
 "});",
 "window.locationAudit=()=>({calls:structuredClone(calls),pending:[...pending.keys()],access:{...access}});",
 "window.settleLocation=async (requestId,response,fail=false)=>{",
 " const operation=pending.get(requestId); if(!operation)throw Error('Unknown pending synthetic request');",
 " pending.delete(requestId); if(fail)operation.reject(Error('Synthetic callback failed')); else operation.resolve(response);",
 " await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));",
 "};",
 "const root=createRoot(document.getElementById('root'));",
 "root.render(createElement(LocationSharePreview,{share:location.search.includes('unavailable')?undefined:share}));",
].join('\n');
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-location-preview',
  configureServer(vite){vite.middlewares.use((request,response,next)=>{
   const path=request.url?.split('?')[0];
   if(path==='/@vite/client'){
    response.setHeader('Content-Type','text/javascript');
    response.end('export const createHotContext=()=>({accept(){},dispose(){},on(){},send(){}});export const injectQuery=(u)=>u;');
    return;
   }
   if(path!==html)return next();
   response.setHeader('Content-Type','text/html');
   response.end('<!doctype html><meta charset="utf-8"><title>Synthetic location</title><div id="root"></div><script type="module" src="'+entry+'"></script>');
  });},
  resolveId(source){if(source===entry)return id;},
  load(source){if(source===id)return fixture;},
 }]});
let browser;
try{
 await server.listen();
 const base=new URL(server.resolvedUrls.local[0]);
 assert.equal(base.hostname,'127.0.0.1');
 const executablePath=process.env.SCHOOLDAY_TEST_CHROMIUM??process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE;
 browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
 const context=await browser.newContext({serviceWorkers:'block'});
 const external=[],errors=[];
 await context.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin===base.origin)return route.continue();
  external.push(url.href);return route.abort();
 });
 await context.routeWebSocket('**/*',async ws=>{external.push(ws.url());await ws.close();});
 const page=await context.newPage();
 page.setDefaultTimeout(8000);
 page.on('pageerror',error=>errors.push(String(error)));
 const btn=name=>page.getByRole('button',{name,exact:true});
 const recipient=page.getByRole('combobox',{name:'Recipient',exact:true});
 const place=page.getByRole('combobox',{name:'Place',exact:true});
 const precise=page.getByRole('checkbox',{name:'Include exact fixture place',exact:true});
 const confirm=btn('Confirm preview'),share=btn('Share synthetic location'),cancel=btn('Cancel preview');
 const region=page.getByRole('region',{name:'Current preview',exact:true});
 const confirmed=page.getByText('Preview confirmed.',{exact:true});
 const acknowledged=page.getByText('Synthetic preview acknowledged.',{exact:true});
 const problem=page.getByText('Could not confirm the synthetic preview. Try again.',{exact:true});
 const audit=()=>page.evaluate(()=>window.locationAudit());
 const settle=(request,response,fail=false)=>page.evaluate(({id,response,fail})=>window.settleLocation(id,response,fail),{id:request.id,response,fail});
 const open=async suffix=>{
  await page.goto(new URL(html+suffix,base).href);
  await page.getByRole('heading',{name:'Synthetic location sharing preview',exact:true}).waitFor();
  await recipient.selectOption({label:'Fixture recipient one'});
  await place.selectOption({label:'Fixture library'});
 };
 const approve=async()=>{
  await confirm.click();
  await confirmed.waitFor();
 };
 const send=async()=>{
  const previous=(await audit()).calls.length;
  await share.click();
  await page.waitForFunction(n=>window.locationAudit().calls.length===n,previous+1);
  return (await audit()).calls.at(-1);
 };

 await open('?unavailable');
 assert.equal(await precise.isChecked(),false);
 assert.equal(await share.isDisabled(),true);
 assert.deepEqual(await audit(),{calls:[],pending:[],access:{location:0,contacts:0}});

 await open('');
 assert.equal(await precise.isChecked(),false);
 assert.equal(await share.isDisabled(),true);
 assert.match(await region.innerText(),/Fixture North District/);
 assert.doesNotMatch(await region.innerText(),/Fixture library/);
 await approve();
 await recipient.selectOption({label:'Fixture recipient two'});
 assert.equal(await share.isDisabled(),true);
 await approve();
 await place.selectOption({label:'Fixture garden'});
 assert.equal(await share.isDisabled(),true);
 await approve();
 await precise.check();
 assert.equal(await share.isDisabled(),true);
 assert.match(await region.innerText(),/Fixture garden/);
 await precise.uncheck();
 assert.equal(await share.isDisabled(),true);
 assert.match(await region.innerText(),/Fixture South District/);
 assert.doesNotMatch(await region.innerText(),/Fixture garden/);
 assert.deepEqual((await audit()).calls,[]);
 await approve();
 const broad=await send();
 assert.deepEqual(broad,{id:broad.id,recipient:'fixture-recipient-two',location:{
  precision:'approximate',district:'Fixture South District',
 }});
 assert.equal(await share.isDisabled(),true);
 await share.evaluate(element=>element.click());
 assert.deepEqual((await audit()).pending,[broad.id]);
 assert.equal((await audit()).calls.length,1);
 assert.equal(await acknowledged.count(),0);
 await settle(broad,{ok:true,...broad,location:{...broad.location,place:'Fixture garden'}});
 await problem.waitFor();
 assert.equal(await acknowledged.count(),0);
 assert.equal(await share.isDisabled(),true);

 await approve();
 const reject=await send();
 assert.notEqual(reject.id,broad.id);
 await settle(reject,null,true);
 await problem.waitFor();
 assert.equal(await acknowledged.count(),0);
 assert.equal(await share.isDisabled(),true);

 await precise.check();
 await approve();
 const exact=await send();
 assert.deepEqual(exact,{id:exact.id,recipient:'fixture-recipient-two',location:{
  precision:'exact',place:'Fixture garden',
 }});
 await settle(exact,{ok:true,...exact,recipient:'fixture-recipient-one'});
 await problem.waitFor();
 assert.equal(await acknowledged.count(),0);

 await approve();
 const canceled=await send();
 await cancel.click();
 await page.getByText('Synthetic preview canceled.',{exact:true}).waitFor();
 assert.equal(await precise.isChecked(),false);
 assert.equal(await share.isDisabled(),true);
 await approve();
 const next=await send();
 await settle(canceled,{ok:true,...canceled});
 assert.equal(await acknowledged.count(),0);
 assert.deepEqual((await audit()).pending,[next.id]);
 await settle(next,{ok:true,...next});
 await acknowledged.waitFor();
 assert.equal(await share.isDisabled(),true);
 const end=await audit();
 assert.equal(end.calls.length,5);
 assert.deepEqual(end.pending,[]);
 assert.deepEqual(end.access,{location:0,contacts:0});
 assert.deepEqual(external,[]);
 assert.deepEqual(errors,[]);
 console.log('SD-060 synthetic location: approximate data only, exact opt-in, reconfirmation, strict mock acknowledgement and cancellation passed without egress.');
}finally{try{await browser?.close();}finally{await server.close();}}
