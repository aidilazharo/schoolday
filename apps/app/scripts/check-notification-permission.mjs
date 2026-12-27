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
    import {createElement,useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {LiveNotifications,PushPermissionOnboarding} from '/src/LiveNotifications.tsx';
    let permission='default',ready=false,devices=0,prompts=0,lookups=0,registrations=0,late=null;
    let serverAccount='fixture-account',disables=0,unsubscribes=0,expectedAccounts=[],lateDisable=null;
    window.fixtureBinding=()=>({disables,unsubscribes,expectedAccounts,waitingDisable:lateDisable!==null});
    window.fixtureChangeCookie=()=>{serverAccount='replacement-account'};
    window.fixtureReleaseDisable=()=>{const resolve=lateDisable;lateDisable=null;resolve()};
    window.fixtureBlockPreference=()=>{
     for(const method of ['getItem','setItem','removeItem']){
      const original=Storage.prototype[method];
      Storage.prototype[method]=function(key,...args){
       if(key==='schoolday-push-disabled:fixture-account')throw new DOMException('Fixture storage blocked','SecurityError');
       return original.call(this,key,...args);
      };
     }
    };
    window.fixture=()=>({prompts,lookups,registrations,waiting:late!==null});
    window.fixtureReady=()=>{ready=true};
    const notificationPermissionStatus=new EventTarget();
    let camera='prompt',cameraQueries=0,cameraRequests=0,reportsCamera=true;
    const cameraPermissionStatus=new EventTarget();
    Object.defineProperty(cameraPermissionStatus,'state',{get:()=>camera});
    let microphone='denied',microphoneQueries=0,reportsMicrophone=true;
    const microphonePermissionStatus=new EventTarget();
    Object.defineProperty(microphonePermissionStatus,'state',{get:()=>microphone});
    window.microphoneFixture=value=>{microphone=value;microphonePermissionStatus.dispatchEvent(new Event('change'))};
    window.microphoneReports=value=>{reportsMicrophone=value;window.dispatchEvent(new Event('focus'))};
    window.microphoneEvidence=()=>microphoneQueries;
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{
     async getUserMedia(){cameraRequests++;throw Error('Settings must not request media access')}
    }});
    window.cameraEvidence=()=>({cameraQueries,cameraRequests});
    window.cameraFixture=(value,event)=>{
     camera=value;
     if(event==='change')cameraPermissionStatus.dispatchEvent(new Event('change'));
     if(event==='focus')window.dispatchEvent(new Event('focus'));
    };
    window.cameraReports=value=>{reportsCamera=value;window.dispatchEvent(new Event('focus'))};
    Object.defineProperty(navigator,'permissions',{configurable:true,value:{
     async query({name}){
      if(name==='notifications')return notificationPermissionStatus;
      if(name==='camera'){
       cameraQueries++;
       if(reportsCamera)return cameraPermissionStatus;
       throw new TypeError('Camera status is not reported');
      }
      if(name==='microphone'){
       microphoneQueries++;
       if(reportsMicrophone)return microphonePermissionStatus;
       throw new TypeError('Microphone status is not reported');
      }
      throw Error('Unexpected permission query');
     }
    }});

    window.fixturePermission=(status,event)=>{
     permission=status;
     if(event==='focus')window.dispatchEvent(new Event('focus'));
     if(event==='visibilitychange')document.dispatchEvent(new Event('visibilitychange'));
     if(event==='permissionchange')notificationPermissionStatus.dispatchEvent(new Event('change'));
    };
    window.holdFixtureSubscription=false;
    window.fixtureRelease=()=>{const resolve=late;late=null;resolve()};
    let finishPrompt;
    window.finishFixturePrompt=value=>{const resolve=finishPrompt;finishPrompt=null;resolve(value)};
    class SyntheticNotification{
     static get permission(){return permission;}
     static async requestPermission(){
      prompts++;
      if(window.holdFixturePrompt)return new Promise(resolve=>{finishPrompt=resolve});
      permission='denied';return permission;
     }
    }
    window.fixtureNotificationSupport=supported=>{
     Object.defineProperty(window,'Notification',{configurable:true,value:supported?SyntheticNotification:undefined});
     window.dispatchEvent(new Event('focus'));
    };
    window.fixtureNotificationSupport(true);
    Object.defineProperty(window,'PushManager',{configurable:true,value:class{}});
    Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{
     async getRegistration(){lookups++;return {active:true,pushManager:{
      async getSubscription(){
       if(window.holdFixtureSubscription)await new Promise(resolve=>{late=resolve});
       return {toJSON:()=>({endpoint:'https://fixture.invalid/push'}),async unsubscribe(){unsubscribes++;return true}};
      }
     }}}
    }});
    const request=async(path,body,token,expectedAccount)=>{
     expectedAccounts.push(expectedAccount);
     if(expectedAccount!==serverAccount)throw Error('Account changed; reopen notification settings.');
     if(path==='/v1/auth/notifications/disable'){
      if(window.holdFixtureDisable)await new Promise(resolve=>{lateDisable=resolve});
      disables++;devices=0;return {ok:true};
     }
     if(path==='/v1/auth/notifications'&&body===undefined)
      return {items:[],unread:0,devices,providers:{web:ready,android:false,ios:false,vapidPublicKey:'unused'}};
     if(path==='/v1/auth/notifications/register'&&permission==='granted'&&body?.subscription?.endpoint==='https://fixture.invalid/push'){
      registrations++;devices++;return {ok:true};
     }
     throw Error('Unexpected fixture route');
    };
    const Component=new URL(location.href).searchParams.has('onboarding')?PushPermissionOnboarding:LiveNotifications;
    function Host(){
     const [active,setActive]=useState(true);
     window.fixtureSignOut=()=>setActive(false);
     const props={token:'fixture',account:'fixture-account',request};
     if(!active)return createElement('h1',null,'Signed out of fixture');
     if(new URL(location.href).searchParams.has('both'))return createElement('div',null,createElement(LiveNotifications,props),createElement(PushPermissionOnboarding,props));
     return createElement(Component,props);
    }
    createRoot(document.getElementById('root')).render(createElement(Host));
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
 const permission=state=>page.getByRole('status').filter({hasText:'Notifications: '+({
  default:'Not decided',denied:'Blocked in browser settings',granted:'Allowed',unsupported:'Unavailable in this browser or context',
 })[state]+'.'});
 const allow=page.getByRole('button',{name:'Allow notifications',exact:true});
 const register=page.getByRole('button',{name:'Register / refresh push',exact:true});
 const evidence=()=>page.evaluate(()=>window.fixture());
 await permission('default').waitFor();
 await page.waitForFunction(()=>window.fixtureBinding().expectedAccounts.length>0);
 assert.equal((await page.evaluate(()=>window.fixtureBinding())).expectedAccounts[0],'fixture-account','initial inbox read must bind the displayed account');
 const cameraStatus=(text)=>page.getByRole('status').filter({hasText:'Camera: '+text+'.'});
 await cameraStatus('Not decided').waitFor({timeout:3000});
 await page.evaluate(()=>window.cameraFixture('denied','change'));
 await cameraStatus('Blocked in browser settings').waitFor();
 await page.evaluate(()=>window.cameraFixture('granted','focus'));
 await cameraStatus('Allowed').waitFor();
 await page.evaluate(()=>window.cameraReports(false));
 await cameraStatus('Status not reported by this browser').waitFor();
 await page.evaluate(()=>window.cameraReports(true));
 await cameraStatus('Allowed').waitFor();
 const microphoneStatus=(text)=>page.getByRole('status').filter({hasText:'Microphone: '+text+'.'});
 await microphoneStatus('Blocked in browser settings').waitFor();
 const beforeMicrophone=await evidence();
 await page.evaluate(()=>window.microphoneFixture('prompt'));
 await microphoneStatus('Not decided').waitFor();
 assert.equal(await cameraStatus('Allowed').count(),1);
 await page.evaluate(()=>window.microphoneFixture('granted'));
 await microphoneStatus('Allowed').waitFor();
 await page.evaluate(()=>window.microphoneReports(false));
 await microphoneStatus('Status not reported by this browser').waitFor();
 assert.equal(await cameraStatus('Allowed').count(),1);
 await page.evaluate(()=>window.microphoneReports(true));
 await microphoneStatus('Allowed').waitFor();
 assert.ok(await page.evaluate(()=>window.microphoneEvidence())>=3);
 assert.deepEqual(await evidence(),beforeMicrophone,'Reading media permissions does not prompt or register notifications');
 const camera=await page.evaluate(()=>window.cameraEvidence());
 assert.ok(camera.cameraQueries>=4);
 assert.equal(camera.cameraRequests,0);
 await page.getByText('Browser push: Server not configured').waitFor();
 assert.equal(await allow.isEnabled(),true);
 assert.equal(await register.isDisabled(),true);

 // Missing browser support is independent of provider readiness or consent;
 // refreshing the status must not request a permission or register a device.
 await page.evaluate(()=>window.fixtureNotificationSupport(false));
 await permission('unsupported').waitFor();
 await page.getByText('Browser push: Not supported on this browser').waitFor();
 assert.equal(await allow.isDisabled(),true);
 assert.equal(await register.isDisabled(),true);
 assert.deepEqual(await evidence(),{prompts:0,lookups:0,registrations:0,waiting:false});
 await page.evaluate(()=>window.fixtureNotificationSupport(true));
 await permission('default').waitFor();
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

 // A settings change while the tab stays focused updates the screen without
 // a browser prompt, subscription lookup, or registration.
 await page.evaluate(()=>window.fixturePermission('denied','permissionchange'));
 await permission('denied').waitFor();
 assert.equal(await register.isDisabled(),true);
 await page.evaluate(()=>window.fixturePermission('granted','permissionchange'));
 await permission('granted').waitFor();
 assert.equal(await register.isEnabled(),true);
 assert.deepEqual(await evidence(),{prompts:1,lookups:0,registrations:0,waiting:false});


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
 // The separate onboarding path must also respect a revocation that
 // arrives while the browser is supplying a previously granted subscription.
 const onboarding=await context.newPage();
 onboarding.on('pageerror',error=>errors.push(error.message));
 await onboarding.goto(new URL(html+'?onboarding=1',origin).href);
 const setup=onboarding.getByRole('region',{name:'Notification setup'});
 await setup.waitFor();
 const enable=setup.getByRole('button',{name:'Enable notifications',exact:true});
 await onboarding.evaluate(()=>window.fixturePermission('denied','permissionchange'));
 await setup.getByText('Allow notifications in browser site settings.').waitFor({timeout:3000});
 await onboarding.evaluate(()=>window.fixturePermission('default','focus'));
 await enable.waitFor();
 await onboarding.evaluate(()=>{window.fixtureReady();window.fixturePermission('granted','permissionchange')});
 await setup.waitFor({state:'detached'});
 await onboarding.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.deepEqual(await onboarding.evaluate(()=>window.fixture()),{prompts:0,lookups:0,registrations:0,waiting:false});

 await onboarding.evaluate(()=>{
  window.fixtureReady();window.holdFixtureSubscription=true;
  window.fixturePermission('granted','visibilitychange');
 });
 await onboarding.waitForFunction(()=>window.fixture().waiting===true);
 await onboarding.evaluate(()=>{
  window.fixturePermission('denied','visibilitychange');window.fixtureRelease();
 });
 await onboarding.getByText('Allow notifications in browser site settings.').waitFor();
 assert.deepEqual(await onboarding.evaluate(()=>window.fixture()),{prompts:0,lookups:1,registrations:0,waiting:false});
 await onboarding.close();

 // The OS setting can change after the result of a prompt was captured
 // but before the pending promise settles. Do not restore an old grant.
 for(const surface of ['settings','onboarding']){
  const delayed=await context.newPage();
  delayed.on('pageerror',error=>errors.push(error.message));
  await delayed.goto(new URL(html+(surface==='onboarding'?'?onboarding=1':''),origin).href);
  await delayed.evaluate(()=>{window.holdFixturePrompt=true;window.fixtureReady()});
  const settings=delayed.getByRole('region',{name:'Notifications',exact:true});
  const setup=delayed.getByRole('region',{name:'Notification setup'});
  const consent=surface==='settings'?settings.getByRole('button',{name:'Allow notifications',exact:true}):setup.getByRole('button',{name:'Enable notifications',exact:true});
  const denied=surface==='settings'?settings.getByText('Notifications: Blocked in browser settings.',{exact:true}):setup.getByText('Allow notifications in browser site settings.');
  await consent.click();
  await delayed.waitForFunction(()=>window.fixture().prompts===1);
  await delayed.evaluate(()=>window.fixturePermission('denied','permissionchange'));
  await denied.waitFor();
  await delayed.evaluate(async()=>{
   window.finishFixturePrompt('granted');
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  assert.ok(await denied.isVisible(),surface+' must keep displaying the current blocked browser permission');
  assert.equal(await delayed.getByText('Browser permission allowed.',{exact:false}).count(),0);
  assert.deepEqual(await delayed.evaluate(()=>window.fixture()),{prompts:1,lookups:0,registrations:0,waiting:false});
  await delayed.close();
 }
 // A user can leave the signed-in screen while a browser operation is
 // still running. A late reply must not register a push device.
 for(const mode of ['settings','onboarding-prompt','onboarding-lookup']){
  const leaving=await context.newPage();
  leaving.on('pageerror',error=>errors.push(error.message));
  await leaving.goto(new URL(html+(mode==='settings'?'':'?onboarding=1'),origin).href);
  await leaving.evaluate(()=>window.fixtureReady());
  if(mode==='onboarding-prompt'){
   await leaving.evaluate(()=>{window.holdFixturePrompt=true});
   await leaving.getByRole('button',{name:'Enable notifications',exact:true}).click();
   await leaving.waitForFunction(()=>window.fixture().prompts===1);
  }else{
   await leaving.evaluate(()=>{window.holdFixtureSubscription=true;window.fixturePermission('granted','visibilitychange')});
   if(mode==='settings'){
    await leaving.getByRole('button',{name:'Refresh',exact:true}).click();
    await leaving.getByRole('button',{name:'Register / refresh push',exact:true}).click();
   }
   await leaving.waitForFunction(()=>window.fixture().waiting);
  }
  await leaving.evaluate(()=>window.fixtureSignOut());
  await leaving.getByRole('heading',{name:'Signed out of fixture'}).waitFor();
  await leaving.evaluate(async mode=>{
   if(mode==='onboarding-prompt'){
    window.fixturePermission('granted');
    window.finishFixturePrompt('granted');
   }else{window.fixtureRelease()}
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  },mode);
  const observed=await leaving.evaluate(()=>window.fixture());
  assert.equal(observed.registrations,0,mode+' cannot register a device after sign-out');
  if(mode==='onboarding-prompt')assert.equal(observed.lookups,0,'A late prompt result should not even look up a subscription');
  await leaving.close();
 }
 // The updated Settings UI always binds reads and mutations to the account
 // that opened it, even when a shared browser cookie has since changed.
 const binding=await page.evaluate(()=>window.fixtureBinding());
 assert.ok(binding.expectedAccounts.length>0);
 assert.ok(binding.expectedAccounts.every(value=>value==='fixture-account'));
 await page.evaluate(()=>window.fixtureChangeCookie());
 await page.getByRole('button',{name:'Disable push',exact:true}).click();
 await page.getByRole('alert').filter({hasText:'Account changed'}).waitFor();
 assert.equal((await page.evaluate(()=>window.fixtureBinding())).disables,0);
 assert.equal((await page.evaluate(()=>window.fixtureBinding())).unsubscribes,0);
 // Disable is session-specific. A late reply after leaving the screen
 // must not touch the shared origin subscription or write another account.
 const disabling=await context.newPage();
 disabling.on('pageerror',error=>errors.push(error.message));
 await disabling.goto(new URL(html,origin).href);
 await disabling.evaluate(()=>{window.fixtureReady();window.fixturePermission('granted','focus');window.holdFixtureDisable=true});
 await disabling.getByRole('button',{name:'Disable push',exact:true}).click();
 await disabling.waitForFunction(()=>window.fixtureBinding().waitingDisable);
 await disabling.evaluate(()=>{window.fixtureSignOut();window.fixtureReleaseDisable()});
 await disabling.getByRole('heading',{name:'Signed out of fixture'}).waitFor();
 await disabling.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 const disabled=await disabling.evaluate(()=>window.fixtureBinding());
 assert.equal(disabled.disables,1);
 assert.equal(disabled.unsubscribes,0);
 await disabling.close();
 // Storage denial cannot resurrect a registration after explicit local disable.
 const deniedContext=await browser.newContext({serviceWorkers:'block'});
 await deniedContext.route('**/*',route=>{
  if(new URL(route.request().url()).origin===new URL(origin).origin)return route.continue();
  external.push(route.request().url());return route.abort();
 });
 const blocked=await deniedContext.newPage();
 blocked.on('pageerror',error=>errors.push(error.message));
 await blocked.goto(new URL(html+'?both=1',origin).href);
 await blocked.evaluate(()=>{window.fixtureBlockPreference();window.fixtureReady();window.holdFixtureSubscription=true;window.fixturePermission('granted','visibilitychange')});
 await blocked.waitForFunction(()=>window.fixture().waiting===true);
 await blocked.getByRole('button',{name:'Disable push',exact:true}).click();
 await blocked.getByText('Push disabled for this session.').waitFor();
 await blocked.evaluate(async()=>{window.fixtureRelease();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))});
 assert.equal((await blocked.evaluate(()=>window.fixture())).registrations,0);
 assert.equal((await blocked.evaluate(()=>window.fixtureBinding())).disables,1);
 await deniedContext.close();
 assert.equal((await page.evaluate(()=>window.cameraEvidence())).cameraRequests,0);
 assert.deepEqual(errors,[]);
 assert.deepEqual(external,[]);
 console.log('Web notification permission: explicit prompt, unsupported/blocked states, independent read-only camera and microphone status, settings refresh, revocation, and stale prompt handling in Settings and onboarding passed.');
}finally{
 await browser?.close();
 await server.close();
}
