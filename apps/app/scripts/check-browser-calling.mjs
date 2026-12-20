import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const fixture=await mkdtemp(join(process.cwd(),'.calling-fixture-'));
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{name:'no-hmr-in-calling-fixture',configureServer(vite){
  vite.middlewares.use((req,res,next)=>{
   if(req.url?.split('?')[0]!=='/@vite/client')return next();
   res.setHeader('Content-Type','text/javascript');
   res.end('export const createHotContext=()=>({accept(){},dispose(){},prune(){},invalidate(){},on(){},off(){},send(){}});export const injectQuery=(u)=>u; const styles=new Map(); export function updateStyle(id,css){let el=styles.get(id);if(!el){el=document.createElement("style");styles.set(id,el);document.head.appendChild(el);}el.textContent=css;} export function removeStyle(id){styles.get(id)?.remove();styles.delete(id);}');
  });
 }}]});
let browser;
try{
 await writeFile(join(fixture,'entry.mjs'),`
 import {createElement} from 'react';
 import {createRoot} from 'react-dom/client';
 import {flushSync} from 'react-dom';
 import {Calls} from '../src/Calls.tsx';
 import {LiveRoomCalls} from '../src/LiveRoomCalls.tsx';
 import {browserCalling} from '../src/browserCalling.ts';
 const host=document.getElementById('root');
 const mount=createRoot(host);
 const rtc=window.RTCPeerConnection;
 const diagnosticApis={VideoEncoder:window.VideoEncoder,VideoDecoder:window.VideoDecoder,VideoFrame:window.VideoFrame,WebTransport:window.WebTransport};
 const mediaCapabilities=navigator.mediaCapabilities;
 const incoming={id:'incoming',contactId:'fixture-contact',outgoing:false,video:true,status:'ringing',expiresAt:Date.now()+10000,name:'Fixture caller',owned:true,description:'v=0'};
 window.show=(kind)=>{
   // Finish the previous component's cleanup before changing the browser
   // capabilities. A previous request or teardown keeps its own case closure.
   flushSync(()=>mount.render(null));
   const log=[];let captures=0,track=null,pendingEnd=null;let accepted=false;
   const sample={offers:0,closed:0,iceCalls:0,transportOpened:0};let finishOffer;
   const diagnostic=kind.startsWith('diagnostics-');
   Object.defineProperty(navigator,'mediaCapabilities',{configurable:true,value:diagnostic&&kind!=='diagnostics-real'?undefined:mediaCapabilities});
   for(const [name,value] of Object.entries(diagnosticApis)){
    Object.defineProperty(window,name,{configurable:true,value:diagnostic&&kind!=='diagnostics-real'?undefined:
     name==='WebTransport'&&kind==='diagnostics-real'?class{constructor(){sample.transportOpened++;throw Error('Must not open a transport');}}:value});
   }
   window.diagnosticsAudit=()=>({...sample});
   window.finishDiagnosticOffer=()=>finishOffer?.({type:'offer',sdp:'fixture-not-returned'});
   const request=async(_path,body)=>{
     if(!body)return {contacts:[{id:'fixture-contact',name:'Fixture contact'}],calls:kind==='unsupported'||kind==='permission-denied'||kind==='allowed'?[{...incoming,status:accepted?'accepted':'ringing'}]:[]};
     log.push(body.action);
     if(body.action==='ice')return {iceServers:[]};
     if(body.action==='accept'&&kind==='allowed'){accepted=true;return {ok:true}}
     if(body.action==='answer'&&kind==='allowed'&&accepted&&body.answer==='v=0')return {ok:true};
     if(body.action==='end'){
      if(kind==='allowed')await new Promise((resolve,reject)=>{pendingEnd=ok=>{pendingEnd=null;if(ok)resolve();else reject(Error('Synthetic end failure'))}});
      return {ok:true};
     }
     throw Error('Unexpected call mutation');
   };
   Object.defineProperty(window,'RTCPeerConnection',{configurable:true,value:kind==='diagnostics-real'?class extends rtc{
    createOffer(){sample.offers++;return super.createOffer();}
    setLocalDescription(){sample.iceCalls++;throw Error('Local diagnostics cannot gather ICE');}
    close(){sample.closed++;super.close();}
   }:kind==='diagnostics-delayed'?class{
    createDataChannel(){return {close(){}};}
    createOffer(){sample.offers++;return new Promise(resolve=>{finishOffer=resolve});}
    setLocalDescription(){sample.iceCalls++;throw Error('Local diagnostics cannot gather ICE');}
    close(){sample.closed++;}
   }:kind==='capture-error'||kind==='permission-denied'||kind==='allowed'?class{
    iceGatheringState='complete';close(){};addTrack(){};
    async setRemoteDescription(){};async createAnswer(){return {type:'answer',sdp:'v=0'}};
    async setLocalDescription(value){this.localDescription=value}
   }:undefined});
   Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{
    captures++;if(kind==='allowed'){
     log.push('captureGranted');
     // Canvas media is generated locally; no actual mic or camera is accessed.
     const synthetic=document.createElement('canvas').captureStream(0);
     track=synthetic.getVideoTracks()[0];
     return synthetic;
    }
    throw new DOMException('Sensitive fixture camera',kind==='permission-denied'?'NotAllowedError':'NotFoundError');
   }});
   Object.defineProperty(window,'WebSocket',{configurable:true,value:undefined});
   window.callsFixture=()=>({log,captures});
   window.callMediaState=()=>({track:track?.readyState,ending:!!pendingEnd});
   window.callEndReply=ok=>pendingEnd(ok);
   const view=kind==='lab'||diagnostic
    ?createElement(Calls,{adult:kind!=='diagnostics-minor'})
    :createElement(LiveRoomCalls,{roomId:'fixture-room',token:'fixture-token',video:true,request,onClose:()=>mount.render(null)});
   flushSync(()=>mount.render(createElement('div',{'data-scenario':kind},view)));
 };
 window.probeMedia=async()=>{
   const t=performance.now();
   const api=browserCalling({isSecureContext,RTCPeerConnection:rtc,MediaStream,WebSocket,WebTransport:window.WebTransport,
    VideoEncoder:window.VideoEncoder,VideoDecoder:window.VideoDecoder,navigator});
   const passiveMs=performance.now()-t;let decode=null;
   if(api.decodeProbe){
    const p=performance.now();
    try{
     const v=await navigator.mediaCapabilities.decodingInfo({type:'file',video:{contentType:'video/webm; codecs="vp8"',width:640,height:360,bitrate:500000,framerate:24}});
     decode={supported:v.supported,smooth:v.smooth,powerEfficient:v.powerEfficient,probeMs:performance.now()-p};
    }catch{decode={unavailable:true}}
   }
   return {api,passiveMs,vp8_360p:decode};
 };
 `);
 await server.listen();
 const origin=server.resolvedUrls.local[0];
 browser=await chromium.launch(process.env.CHROME?{executablePath:process.env.CHROME}:{});
 const context=await browser.newContext({serviceWorkers:'block'});
 const external=[];
 await context.routeWebSocket('**/*',async ws=>{external.push(ws.url());await ws.close();});
 await context.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.href===origin)return route.fulfill({contentType:'text/html',body:`<div id="root"></div><script type="module" src="/${basename(fixture)}/entry.mjs"></script>`});
  if(url.origin===new URL(origin).origin)return route.continue();
  external.push(url.origin);return route.abort();
 });
 const page=await context.newPage();
 const pageErrors=[];page.on('pageerror',error=>{pageErrors.push(error.message);console.error(error.message)});
 await page.goto(origin);
 await page.waitForFunction(()=>typeof window.show==='function');
 const probe=await page.evaluate(()=>window.probeMedia());
 assert.equal(typeof probe.api.webTransport,'boolean');
 assert.equal(typeof probe.api.webCodecs,'boolean');
 console.log('Browser-local capability sample, no media capture or transport:',JSON.stringify(probe));
 const show=async kind=>{
  await page.evaluate(value=>window.show(value),kind);
  const scope=page.locator('[data-scenario='+kind+']');
  await scope.waitFor({state:'attached'});
  return scope;
 };
 const unsupported=await show('unsupported');
 await unsupported.getByText('Calling is not supported in this browser. You can still use chat.').waitFor();
 await unsupported.getByRole('combobox',{name:'Contact'}).selectOption('fixture-contact');
 assert.equal(await unsupported.getByRole('button',{name:'Start video call'}).isDisabled(),true);
 assert.equal(await unsupported.getByRole('button',{name:'Accept',exact:true}).isDisabled(),true);
 assert.deepEqual(await page.evaluate(()=>window.callsFixture()),{log:[],captures:0});
 await unsupported.getByRole('button',{name:'Decline',exact:true}).click();
 await page.waitForFunction(()=>window.callsFixture().log.includes('end'));
 assert.deepEqual(await page.evaluate(()=>window.callsFixture()),{log:['end'],captures:0});
 const captureError=await show('capture-error');
 await captureError.getByRole('combobox',{name:'Contact'}).selectOption('fixture-contact');
 await captureError.getByRole('button',{name:'Start video call'}).click();
 await captureError.getByText(/No compatible camera or microphone/).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.callsFixture()),{log:['ice'],captures:1});
 const permissionDenied=await show('permission-denied');
 await permissionDenied.getByRole('button',{name:'Accept',exact:true}).click();
 await permissionDenied.getByText(/Camera or microphone access was not granted/).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.callsFixture()),{log:['ice'],captures:1});
 await permissionDenied.getByRole('button',{name:'Decline',exact:true}).click();
 await page.waitForFunction(()=>window.callsFixture().log.includes('end'));
 assert.deepEqual(await page.evaluate(()=>window.callsFixture()),{log:['ice','end'],captures:1});
 const lab=await show('lab');
 await lab.getByRole('heading',{name:/development lab/}).waitFor();
 assert.equal(await lab.getByRole('combobox',{name:'Signalling'}).inputValue(),'manual');
 assert.equal(await lab.getByRole('option',{name:'WebSocket relay'}).evaluate(option=>option.disabled),true);
 await lab.getByText(/WebSocket relay is unavailable/).waitFor();
 assert.equal(await lab.getByRole('button',{name:'Create offer / call'}).isDisabled(),true);
 assert.deepEqual(await page.evaluate(()=>window.callsFixture()),{log:[],captures:0});
 const real=await show('diagnostics-real');
 const panel=real.getByRole('region',{name:'Local calling diagnostics',exact:true});
 await panel.waitFor();
 assert.deepEqual(await page.evaluate(()=>window.diagnosticsAudit()),{offers:0,closed:0,iceCalls:0,transportOpened:0});
 await panel.getByRole('button',{name:'Run local diagnostics',exact:true}).click();
 await panel.getByText('Local diagnostics finished.',{exact:true}).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.diagnosticsAudit()),{offers:1,closed:1,iceCalls:0,transportOpened:0});
 assert.deepEqual(await page.evaluate(()=>window.callsFixture()),{log:[],captures:0});
 const passed=(label)=>panel.getByText(label,{exact:true}).locator('xpath=following-sibling::dd[1]').getByText('Passed',{exact:true});
 await passed('Local WebRTC offer test').waitFor();
 const vp8Available=await page.evaluate(async()=>{
  if(typeof window.VideoEncoder?.isConfigSupported!=='function'||typeof window.VideoDecoder?.isConfigSupported!=='function'||typeof VideoFrame!=='function')return false;
  const [enc,dec]=await Promise.all([
   VideoEncoder.isConfigSupported({codec:'vp8',width:64,height:64,bitrate:100000,framerate:30}),
   VideoDecoder.isConfigSupported({codec:'vp8',codedWidth:64,codedHeight:64}),
  ]);
  return !!enc.supported&&!!dec.supported;
 });
 if(vp8Available)await passed('Local WebCodecs test').waitFor();

 const missing=await show('diagnostics-missing');
 const fallback=missing.getByRole('region',{name:'Local calling diagnostics',exact:true});
 await fallback.getByRole('button',{name:'Run local diagnostics',exact:true}).click();
 await fallback.getByText('Local diagnostics finished.',{exact:true}).waitFor();
 assert.ok(await fallback.getByText('Unavailable',{exact:true}).count()>=3);
 assert.equal(await fallback.getByText('Passed',{exact:true}).count(),0);
 assert.deepEqual(await page.evaluate(()=>window.callsFixture()),{log:[],captures:0});

 const delayed=await show('diagnostics-delayed');
 const canceled=delayed.getByRole('region',{name:'Local calling diagnostics',exact:true});
 await canceled.getByRole('button',{name:'Run local diagnostics',exact:true}).click();
 await page.waitForFunction(()=>window.diagnosticsAudit().offers===1);
 await canceled.getByRole('button',{name:'Cancel diagnostics',exact:true}).click();
 await canceled.getByText('Local diagnostics canceled.',{exact:true}).waitFor();
 await page.evaluate(()=>window.finishDiagnosticOffer());
 assert.equal(await canceled.getByText('Local diagnostics finished.',{exact:true}).count(),0);
 assert.deepEqual(await page.evaluate(()=>window.diagnosticsAudit()),{offers:1,closed:1,iceCalls:0,transportOpened:0});
 const minor=await show('diagnostics-minor');
 assert.equal(await minor.getByRole('region',{name:'Local calling diagnostics',exact:true}).count(),0);
 assert.equal(await minor.getByRole('button',{name:'Run local diagnostics',exact:true}).count(),0);

 const allowed=await show('allowed');
 await allowed.getByRole('button',{name:'Accept',exact:true}).click();
 await allowed.getByText('Connecting…',{exact:true}).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.callsFixture()),{log:['ice','captureGranted','accept','answer'],captures:1});
 assert.equal((await page.evaluate(()=>window.callMediaState())).track,'live');
 await allowed.getByRole('button',{name:'End call',exact:true}).click();
 await page.waitForFunction(()=>window.callMediaState().ending);
 assert.deepEqual(await page.evaluate(()=>window.callMediaState()),{track:'ended',ending:true},'End must stop local media before the server responds');
 await page.evaluate(()=>window.callEndReply(false));
 await allowed.getByText('Call ended on this device. The server did not confirm the end.',{exact:true}).waitFor();
 assert.equal((await page.evaluate(()=>window.callMediaState())).track,'ended');
 assert.equal(await allowed.getByRole('button',{name:'End call',exact:true}).isVisible(),false);
 assert.deepEqual(external,[]);
 assert.deepEqual(pageErrors,[]);
 console.log('Calling UI checks passed: unsupported media makes no call mutation; decline remains available; capture failure is safe; manual fallback survives; local sample and cancellation do not transmit or capture; ending closes local media without waiting for the server; no external traffic.');
}finally{
 if(browser)await browser.close();
 await server.close();
 await rm(fixture,{recursive:true,force:true});
}
