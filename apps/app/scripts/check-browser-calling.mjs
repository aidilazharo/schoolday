import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const fixture=await mkdtemp(join(process.cwd(),'.calling-fixture-'));
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']}});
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
 const incoming={id:'incoming',contactId:'fixture-contact',outgoing:false,video:true,status:'ringing',expiresAt:Date.now()+10000,name:'Fixture caller',owned:true,description:'v=0'};
 window.show=(kind)=>{
   // Finish the previous component's cleanup before changing the browser
   // capabilities. A previous request or teardown keeps its own case closure.
   flushSync(()=>mount.render(null));
   const log=[];let captures=0,track=null,pendingEnd=null;let accepted=false;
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
   Object.defineProperty(window,'RTCPeerConnection',{configurable:true,value:kind==='capture-error'||kind==='permission-denied'||kind==='allowed'?class{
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
   const view=kind==='lab'
    ?createElement(Calls,{adult:true})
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
 await context.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.href===origin)return route.fulfill({contentType:'text/html',body:`<div id="root"></div><script type="module" src="/${basename(fixture)}/entry.mjs"></script>`});
  if(url.origin===new URL(origin).origin)return route.continue();
  external.push(url.origin);return route.abort();
 });
 const page=await context.newPage();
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
 console.log('Calling UI checks passed: unsupported media makes no call mutation; decline remains available; capture failure is safe; manual fallback survives; ending closes local media without waiting for the server; no external traffic.');
}finally{
 if(browser)await browser.close();
 await server.close();
 await rm(fixture,{recursive:true,force:true});
}
