// Loopback fixture only: no real relationships, identities, or access changes.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-guardian-preview.html',entry='/__sd-guardian-preview.mjs',id='\0sd-guardian-preview';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-guardian-consent',
  configureServer(vite){vite.middlewares.use(html,(_req,res)=>{
   res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Synthetic guardian consent preview</title><div id="root"></div><script type="module" src="'+entry+'"></script>');
  })},
  resolveId(url){if(url===entry)return id},
  load(url){if(url===id)return `
   import {createElement} from 'react';import {createRoot} from 'react-dom/client';
   import {GuardianConsentPreview} from '/scripts/fixtures/guardian-consent/GuardianConsentPreview.tsx';
   const writes=[];
   let pending;
   const save=command=>{
    writes.push(command);
    return new Promise((resolve,reject)=>{if(pending)throw Error('Concurrent synthetic save');pending={resolve,reject};});
   };
   window.fixtureEvidence=()=>({writes:structuredClone(writes),pending:!!pending});
   window.fixtureSettle=(argument,fail=false)=>{
    if(!pending)throw Error('No pending synthetic save');
    const next=pending;pending=undefined;
    if(fail)next.reject(Error('Synthetic save failure'));else next.resolve(argument);
   };
   let loadValue=null,loads=0;
   const load=async()=>{loads++;return loadValue};
   window.fixtureLoadValue=value=>{loadValue=value};
   window.fixtureLoads=()=>loads;
   const root=createRoot(document.getElementById('root'));
   root.render(createElement(GuardianConsentPreview,{load,save}));
  `;}
 }]
});
let browser;
try{
 await server.listen();
 const url=new URL(html,server.resolvedUrls.local[0]);
 assert.equal(url.hostname,'127.0.0.1');
 browser=await chromium.launch(process.env.SCHOOLDAY_TEST_CHROMIUM?{executablePath:process.env.SCHOOLDAY_TEST_CHROMIUM}:{});
 const context=await browser.newContext({serviceWorkers:'block'});
 let egress=0;
 await context.route('**/*',route=>{
  if(new URL(route.request().url()).origin===url.origin)return route.continue();
  egress++;return route.abort();
 });
 const page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(url.href);
 await page.getByRole('heading',{name:'Class activities consent preview'}).waitFor();
 const evidence=()=>page.evaluate(()=>window.fixtureEvidence());
 const statusError=page.getByText('Could not confirm the preview decision. Try again.',{exact:true});
 const loadError=page.getByText('Could not load preview relationships.',{exact:true});
 const first=page.getByRole('region',{name:'Relationship 1',exact:true});
 const second=page.getByRole('region',{name:'Relationship 2',exact:true});
 const button=(row,name)=>row.getByRole('button',{name,exact:true});
 const rowStatus=(row,label)=>row.getByText(label,{exact:true});
 const retryLoad=page.getByRole('button',{name:'Retry loading',exact:true});
 const policy={scope:'class-activities',policyVersion:1};
 const firstId='00000000-0000-4000-8000-000000000001',secondId='00000000-0000-4000-8000-000000000002';
 const relationships=[
  {id:firstId,institutionId:'synthetic-classroom-one',granted:false},
  {id:secondId,institutionId:'synthetic-classroom-two',granted:true},
 ];
 await loadError.waitFor();
 assert.equal(await first.count(),0,'An unknown load must not invent relationships');
 assert.equal(await page.getByRole('button',{name:'Allow',exact:true}).count(),0);
 assert.deepEqual(await evidence(),{writes:[],pending:false});
 await page.evaluate(value=>window.fixtureLoadValue(value),{...policy,guardianships:relationships});
 await retryLoad.click();
 await first.waitFor();
 await second.waitFor();
 await first.getByText('Institution: synthetic-classroom-one',{exact:true}).waitFor();
 await second.getByText('Institution: synthetic-classroom-two',{exact:true}).waitFor();
 await rowStatus(first,'Not allowed').waitFor();
 await rowStatus(second,'Allowed').waitFor();
 assert.equal(await button(first,'Withdraw').isDisabled(),true);
 assert.equal(await button(second,'Allow').isDisabled(),true);
 assert.equal(await page.evaluate(()=>window.fixtureLoads()),2);
 assert.deepEqual(await evidence(),{writes:[],pending:false},'Loading and retrying a load never saves consent');

 const grant={...policy,guardianshipId:firstId,decision:'grant'};
 const revoke={...policy,guardianshipId:secondId,decision:'revoke'};
 const reply=(decision)=>({ok:true,...policy,decision});
 async function hold(row,action,expected){
  await button(row,action).click();
  await page.getByText('Saving preview decision…',{exact:true}).waitFor();
  assert.deepEqual(await evidence(),{writes:expected,pending:true});
  for(const target of [first,second]){
   assert.equal(await button(target,'Allow').isDisabled(),true);
   assert.equal(await button(target,'Withdraw').isDisabled(),true);
  }
 }
 const settle=(value,fail=false)=>page.evaluate(({value,fail})=>window.fixtureSettle(value,fail),{value,fail});
 async function unchanged(){
  await rowStatus(first,'Not allowed').waitFor();
  await rowStatus(second,'Allowed').waitFor();
 }
 await hold(first,'Allow',[grant]);
 await unchanged();
 await settle(null,true);
 await statusError.waitFor();
 await unchanged();
 assert.deepEqual(await evidence(),{writes:[grant],pending:false},'Failed save does not automatically retry');
 await hold(first,'Allow',[grant,grant]);
 await unchanged();
 await settle(reply('revoke'));
 await statusError.waitFor();
 await unchanged();
 assert.deepEqual(await evidence(),{writes:[grant,grant],pending:false},'Mismatched acknowledgement does not retry');
 await hold(first,'Allow',[grant,grant,grant]);
 await settle(reply('grant'));
 await rowStatus(first,'Allowed').waitFor();
 await rowStatus(second,'Allowed').waitFor();
 await hold(second,'Withdraw',[grant,grant,grant,revoke]);
 await rowStatus(second,'Allowed').waitFor();
 await settle(reply('revoke'));
 await rowStatus(second,'Not allowed').waitFor();
 await rowStatus(first,'Allowed').waitFor();
 assert.deepEqual(await evidence(),{writes:[grant,grant,grant,revoke],pending:false});
 assert.equal(await page.getByText(firstId,{exact:false}).count(),0);
 assert.equal(await page.getByText(secondId,{exact:false}).count(),0);
 assert.deepEqual(errors,[]);
 assert.equal(egress,0,'Guardian preview fixture must not attempt external requests');
 console.log('Guardian consent preview: synthetic load, explicit held/failed/mismatched saves, manual retry and row-scoped confirmation passed; no external requests.');
}finally{
 try{await browser?.close();}finally{await server.close();}
}
