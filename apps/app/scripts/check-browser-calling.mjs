import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const fixture=await mkdtemp(join(process.cwd(),'.calling-fixture-'));
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},optimizeDeps:{include:['react','react-dom/client','react/jsx-runtime']}});
let browser;
try{
 await writeFile(join(fixture,'entry.mjs'),`
 import {createElement} from 'react';
 import {createRoot} from 'react-dom/client';
 import {Calls} from '../src/Calls.tsx';
 import {LiveRoomCalls} from '../src/LiveRoomCalls.tsx';
 import {browserCalling} from '../src/browserCalling.ts';
 const mount=createRoot(document.getElementById('root'));
 const rtc=window.RTCPeerConnection;
 let mode='';let log=[];let captures=0;let accepted=false;
 const incoming={id:'incoming',contactId:'fixture-contact',outgoing:false,video:true,status:'ringing',expiresAt:Date.now()+10000,name:'Fixture caller',owned:true,description:'v=0'};
 const request=async(_path,body)=>{
   if(!body)return {contacts:[{id:'fixture-contact',name:'Fixture contact'}],calls:mode==='unsupported'||mode==='permission-denied'||mode==='allowed'?[{...incoming,status:accepted?'accepted':'ringing'}]:[]};
   log.push(body.action);
   if(body.action==='ice')return {iceServers:[]};
   if(body.action==='accept'&&mode==='allowed'){accepted=true;return {ok:true}}
   if(body.action==='answer'&&mode==='allowed'&&accepted&&body.answer==='v=0')return {ok:true};
   if(body.action==='end')return {ok:true};
   throw Error('Unexpected call mutation');
 };
 window.show=(kind)=>{
   mode=kind;log=[];captures=0;accepted=false;
   Object.defineProperty(window,'RTCPeerConnection',{configurable:true,value:kind==='capture-error'||kind==='permission-denied'||kind==='allowed'?class{
    iceGatheringState='complete';close(){};addTrack(){};
    async setRemoteDescription(){};async createAnswer(){return {type:'answer',sdp:'v=0'}};
    async setLocalDescription(value){this.localDescription=value}
   }:undefined});
   Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{
    captures++;if(mode==='allowed'){log.push('captureGranted');return new MediaStream()}
    throw new DOMException('Sensitive fixture camera',mode==='permission-denied'?'NotAllowedError':'NotFoundError');
   }});
   Object.defineProperty(window,'WebSocket',{configurable:true,value:undefined});
   if(kind==='lab'){mount.render(createElement(Calls,{key:kind,adult:true}));return;}
   mount.render(createElement(LiveRoomCalls,{key:kind,roomId:'fixture-room',token:'fixture-token',video:true,request,onClose:()=>mount.render(null)}));
 };
 window.callsFixture=()=>({log,captures});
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
 await page.evaluate(()=>window.show('unsupported'));
 await page.getByText('Calling is not supported in this browser. You can still use chat.').waitFor();
 await page.getByRole('combobox',{name:'Contact'}).selectOption('fixture-contact');
 assert.equal(await page.getByRole('button',{name:'Start video call'}).isDisabled(),true);
 assert.equal(await page.getByRole('button',{name:'Accept',exact:true}).isDisabled(),true);
 assert.deepEqual(await page.evaluate(()=>window.callsFixture()),{log:[],captures:0});
 await page.getByRole('button',{name:'Decline',exact:true}).click();
 await page.waitForFunction(()=>window.callsFixture().log.includes('end'));
 assert.deepEqual(await page.evaluate(()=>window.callsFixture()),{log:['end'],captures:0});
 await page.evaluate(()=>window.show('capture-error'));
 await page.getByRole('combobox',{name:'Contact'}).selectOption('fixture-contact');
 await page.getByRole('button',{name:'Start video call'}).click();
 await page.getByText(/No compatible camera or microphone/).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.callsFixture()),{log:['ice'],captures:1});
 await page.evaluate(()=>window.show('permission-denied'));
 await page.getByRole('button',{name:'Accept',exact:true}).click();
 await page.getByText(/Camera or microphone access was not granted/).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.callsFixture()),{log:['ice'],captures:1});
 await page.getByRole('button',{name:'Decline',exact:true}).click();
 await page.waitForFunction(()=>window.callsFixture().log.includes('end'));
 assert.deepEqual(await page.evaluate(()=>window.callsFixture()),{log:['ice','end'],captures:1});
 await page.evaluate(()=>window.show('lab'));
 await page.getByRole('heading',{name:/development lab/}).waitFor();
 assert.equal(await page.getByRole('combobox',{name:'Signalling'}).inputValue(),'manual');
 assert.equal(await page.getByRole('option',{name:'WebSocket relay'}).evaluate(option=>option.disabled),true);
 await page.getByText(/WebSocket relay is unavailable/).waitFor();
 assert.equal(await page.getByRole('button',{name:'Create offer / call'}).isDisabled(),true);
 assert.deepEqual(await page.evaluate(()=>window.callsFixture()),{log:[],captures:0});
 await page.evaluate(()=>window.show('allowed'));
 await page.getByRole('button',{name:'Accept',exact:true}).click();
 await page.getByText('Connecting…',{exact:true}).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.callsFixture()),{log:['ice','captureGranted','accept','answer'],captures:1});
 await page.getByRole('button',{name:'End call',exact:true}).click();
 await page.waitForFunction(()=>window.callsFixture().log.includes('end'));
 assert.deepEqual(external,[]);
 console.log('Calling UI checks passed: unsupported media makes no call mutation; decline remains available; capture failure is safe; manual fallback survives; no external traffic.');
}finally{
 if(browser)await browser.close();
 await server.close();
 await rm(fixture,{recursive:true,force:true});
}
