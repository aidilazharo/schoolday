// Synthetic live Settings component fixture. Never grants real permissions,
// starts service workers, creates a push token, or uses a network provider.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__schoolday-notification-permission.html';
const entry='/__schoolday-notification-permission.js';
const fixtureModule='\0schoolday-notification-permission-fixture';
const server=await createServer({
 mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-notification-permission',
  configureServer(vite){
   vite.middlewares.use(html,(_req,res)=>{
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.end('<!doctype html><title>Local notification permissions</title><div id="root"></div><script type="module" src="'+entry+'"></script>');
   });
  },
  resolveId(id){if(id===entry)return fixtureModule;},
  load(id){
   if(id===fixtureModule)return `
    import {createElement} from 'react';
    import {createRoot} from 'react-dom/client';
    import {LiveNotifications} from '/src/LiveNotifications.tsx';
    let permission='default',ready=false,devices=0,prompts=0,lookups=0,registrations=0,late=null;
    window.fixture=()=>({prompts,lookups,registrations,waiting:late!==null});
    window.fixtureReady=()=>{ready=true};
    window.fixturePermission=(status,event)=>{
     permission=status;
     if(event==='focus')window.dispatchEvent(new Event('focus'));
     if(event==='visibilitychange')document.dispatchEvent(new Event('visibilitychange'));
    };
    window.holdFixtureSubscription=false;
    window.fixtureRelease=()=>{const resolve=late;late=null;resolve()};
    class SyntheticNotification{
     static get permission(){return permission;}
     static async requestPermission(){prompts++;permission='denied';return permission;}
    }
    Object.defineProperty(window,'Notification',{configurable:true,value:SyntheticNotification});
    Object.defineProperty(window,'PushManager',{configurable:true,value:class{}});
    Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{
     async getRegistration(){lookups++;return {active:true,pushManager:{
      async getSubscription(){
       if(window.holdFixtureSubscription)await new Promise(resolve=>{late=resolve});
       return {toJSON:()=>({endpoint:'https://fixture.invalid/push'})};
      }
     }}}
    }});
    const request=async(path,body)=>{
     if(path==='/v1/auth/notifications'&&body===undefined)
      return {items:[],unread:0,devices,providers:{web:ready,android:false,ios:false,vapidPublicKey:'unused'}};
     if(path==='/v1/auth/notifications/register'&&permission==='granted'&&body?.subscription?.endpoint==='https://fixture.invalid/push'){
      registrations++;devices++;return {ok:true};
     }
     throw Error('Unexpected fixture route');
    };
    createRoot(document.getElementById('root')).render(createElement(LiveNotifications,{token:'fixture',account:'fixture-account',request}));
   `;
  },
 }],
});

let browser;
try{
 await server.listen();
 const origin=server.resolvedUrls.local[0];
 browser=await chromium.launch(process.env.SCHOOLDAY_TEST_CHROMIUM?{executablePath:process.env.SCHOOLDAY_TEST_CHROMIUM}:{});
 const context=await browser.newContext({serviceWorkers:'block'});
 const external=[];
 await context.route('**/*',route=>{
  if(new URL(route.request().url()).origin===new URL(origin).origin)return route.continue();
  external.push(route.request().url());return route.abort();
 });
 const page=await context.newPage();
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(new URL(html,origin).href);
 const permission=state=>page.getByRole('status').filter({hasText:'Notifications: '+state+'.'});
 const allow=page.getByRole('button',{name:'Allow notifications',exact:true});
 const register=page.getByRole('button',{name:'Register / refresh push',exact:true});
 const evidence=()=>page.evaluate(()=>window.fixture());
 await permission('default').waitFor();
 await page.getByText('Browser push: Server not configured').waitFor();
 assert.equal(await allow.isEnabled(),true);
 assert.equal(await register.isDisabled(),true);
 await allow.click();
 await permission('denied').waitFor();
 assert.equal(await allow.isDisabled(),true);
 assert.deepEqual(await evidence(),{prompts:1,lookups:0,registrations:0,waiting:false});

 await page.evaluate(()=>window.fixturePermission('granted','focus'));
 await permission('granted').waitFor();
 assert.equal(await allow.isDisabled(),true);
 assert.equal(await register.isDisabled(),true);
 await page.evaluate(()=>window.fixtureReady());
 await page.getByRole('button',{name:'Refresh',exact:true}).click();
 await page.getByText('Browser push: Not registered').waitFor();

 // Browser settings can change without a focus event. A stale enabled button
 // must still read current permission before contacting browser push.
 await page.evaluate(()=>window.fixturePermission('denied'));
 await register.click();
 await page.getByRole('alert').filter({hasText:'Notification permission not granted'}).waitFor();
 assert.deepEqual(await evidence(),{prompts:1,lookups:0,registrations:0,waiting:false});

 await page.evaluate(()=>window.fixturePermission('granted','visibilitychange'));
 await permission('granted').waitFor();
 await page.evaluate(()=>{window.holdFixtureSubscription=true});
 await register.click();
 await page.waitForFunction(()=>window.fixture().waiting===true);
 await page.evaluate(()=>{window.fixturePermission('denied','focus');window.fixtureRelease();});
 await permission('denied').waitFor();
 await page.getByRole('alert').filter({hasText:'Notification permission not granted'}).waitFor();
 assert.equal(await register.isDisabled(),true);
 assert.deepEqual(await evidence(),{prompts:1,lookups:1,registrations:0,waiting:false});

 await page.evaluate(()=>{window.holdFixtureSubscription=false;window.fixturePermission('granted','focus');});
 await permission('granted').waitFor();
 await register.click();
 await page.getByText('Browser push: Registered for this session').waitFor();
 assert.deepEqual(await evidence(),{prompts:1,lookups:2,registrations:1,waiting:false});
 assert.deepEqual(errors,[]);
 assert.deepEqual(external,[]);
 console.log('Web notification permission: sole explicit prompt, provider-independent consent, site-settings refresh and revoked registration barrier passed.');
}finally{
 await browser?.close();
 await server.close();
}
