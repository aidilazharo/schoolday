// SD-055: generated loopback-only audio; no microphone or network services.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-voice-draft.html', entry='/__sd-voice-draft.mjs', id='\0sd-voice-draft';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-voice-draft',
  configureServer(vite){vite.middlewares.use((req,res,next)=>{
   if(req.url?.split('?')[0]==='/@vite/client'){
    res.setHeader('Content-Type','text/javascript');
    res.end('export const createHotContext=()=>({accept(){},dispose(){},on(){},send(){}}); export const injectQuery=(u)=>u;');
    return;
   }
   if(req.url?.split('?')[0]!==html)return next();
   res.setHeader('Content-Type','text/html');
   res.end('<!doctype html><meta charset="utf-8"><title>Generated audio fixture</title><div id="root"></div><script type="module" src="'+entry+'"></script>');
  });},
  resolveId(source){if(source===entry)return id;},
  load(resolved){if(resolved!==id)return;
   return [
    "import React from 'react';",
    "import {createRoot} from 'react-dom/client';",
    "import {VoiceDraftPreview} from '/scripts/fixtures/voice-draft/VoiceDraftPreview.tsx';",
    "const mode=new URLSearchParams(location.search).get('mode');",
    "const audit=window.audit={opened:0,disposed:0,chunks:0,stopCalls:0,ended:0,revoked:[],created:[],microphone:0};",
    "Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:()=>{audit.microphone++;throw Error('No microphone in this fixture');}});",
    "const makeUrl=URL.createObjectURL.bind(URL),revokeUrl=URL.revokeObjectURL.bind(URL);",
    "URL.createObjectURL=(blob)=>{const url=makeUrl(blob); audit.created.push(url); return url;};",
    "URL.revokeObjectURL=(url)=>{audit.revoked.push(url); revokeUrl(url);};",
    "function createGenerated(){",
    "const context=new AudioContext(),sink=context.createMediaStreamDestination(),tone=context.createOscillator(),gain=context.createGain();",
    "tone.frequency.value=440; gain.gain.value=.05; tone.connect(gain).connect(sink);",
    "const recorder=new MediaRecorder(sink.stream); recorder.addEventListener('dataavailable',e=>{if(e.data.size)audit.chunks++;}); audit.opened++; tone.start(); void context.resume();",
    "return {recorder,dispose(){audit.disposed++; tone.stop(); tone.disconnect(); gain.disconnect();",
    "for(const track of sink.stream.getTracks()){track.stop(); if(track.readyState==='ended')audit.ended++;} void context.close();}};",
    "}",
    "function createDouble(){",
    "class Recorder extends EventTarget{",
    "state='inactive'; mimeType='audio/webm';",
    "start(){this.state='recording'; if(mode==='error'){setTimeout(()=>this.dispatchEvent(new Event('error')),30);} }",
    "stop(){audit.stopCalls++; this.state='inactive'; setTimeout(()=>{this.emit(mode==='empty'?0:mode==='oversize'?81:16);this.dispatchEvent(new Event('stop'));},50);}",
    "emit(size){const e=new Event('dataavailable'); Object.defineProperty(e,'data',{value:new Blob([new Uint8Array(size)],{type:this.mimeType})}); this.dispatchEvent(e);}",
    "}",
    "const recorder=new Recorder(); audit.opened++; return {recorder,dispose(){audit.disposed++;}};",
    "}",
    "const root=createRoot(document.getElementById('root'));",
    "window.unmountVoiceDraft=()=>root.unmount();",
    "root.render(React.createElement(VoiceDraftPreview,{createRecorder:mode==='unavailable'?undefined:mode==='generated'?createGenerated:mode==='create-error'?()=>{throw Error('fixture setup error');}:createDouble,maxDurationMs:mode==='timed'?110:3000,maxBytes:mode==='generated'?128*1024:80}));",
   ].join('\n');
  }
 }]});
let browser;
try{
 await server.listen();
 const base=server.resolvedUrls.local[0], address=new URL(base), origin=address.origin;
 assert.equal(address.hostname,'127.0.0.1');
 const executablePath=process.env.SCHOOLDAY_TEST_CHROMIUM??process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE;
 browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
 const context=await browser.newContext({serviceWorkers:'block'});
 const external=[], errors=[];
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin===origin)return route.continue();
  external.push(url.href); return route.abort();
 });
 await context.routeWebSocket('**/*',async ws=>{external.push(ws.url()); await ws.close();});
 const page=await context.newPage();
 page.on('pageerror',error=>errors.push(String(error)));
 const record=page.getByRole('button',{name:'Record synthetic audio',exact:true});
 const finish=page.getByRole('button',{name:'Finish recording',exact:true});
 const discard=page.getByRole('button',{name:'Discard draft',exact:true});
 const audio=page.locator('audio[aria-label="Local voice draft"]');
 const open=async mode=>{
  await page.goto(new URL(html+'?mode='+mode,base).href);
  await record.waitFor();
 };
 const count=()=>page.evaluate(()=>({opened:window.audit.opened,disposed:window.audit.disposed,revoked:window.audit.revoked.length,created:window.audit.created.length,microphone:window.audit.microphone,ended:window.audit.ended,stopCalls:window.audit.stopCalls}));
 await open('unavailable');
 assert.equal(await record.isDisabled(),true);
 assert.equal((await count()).opened,0);

 await open('generated');
 assert.equal((await count()).opened,0);
 await record.click();
 await finish.waitFor();
 await page.waitForFunction(()=>window.audit.chunks>=1);
 await finish.click();
 await audio.waitFor();
 assert.equal(await audio.evaluate(el=>el.hasAttribute('controls')&&!el.autoplay&&el.paused),true);
 await page.waitForFunction(()=>document.querySelector('audio')?.readyState>=2);
 await audio.evaluate(async el=>{el.muted=true;await el.play();});
 await page.waitForFunction(()=>document.querySelector('audio')?.currentTime>0);
 const firstUrl=await audio.evaluate(el=>el.src);
 const firstChunkCount=await page.evaluate(()=>window.audit.chunks);
 await discard.click();
 await audio.waitFor({state:'detached'});
 assert.deepEqual(await page.evaluate(()=>window.audit.revoked),[firstUrl]);
 await record.click();
 await page.waitForFunction(previous=>window.audit.chunks>previous,firstChunkCount);
 await finish.click();
 await audio.waitFor();
 const secondUrl=await audio.evaluate(el=>el.src);
 assert.notEqual(firstUrl,secondUrl);
 await page.evaluate(()=>window.unmountVoiceDraft());
 assert.deepEqual(await page.evaluate(()=>window.audit.revoked),[firstUrl,secondUrl]);
 assert.deepEqual(await count(),{opened:2,disposed:2,revoked:2,created:2,microphone:0,ended:2,stopCalls:0});

 await open('timed');
 await record.click();
 await audio.waitFor();
 assert.equal((await count()).stopCalls,1);
 assert.equal((await count()).disposed,1);

 for(const [mode,notice] of [
  ['empty','No audio was recorded.'],['oversize','Local voice draft is too large.'],
  ['error','Could not finish the local voice draft.'],['create-error','Synthetic recording is unavailable.'],
 ]){
  await open(mode);
  await record.click();
  if(mode==='empty'||mode==='oversize')await finish.click();
  await page.getByRole('alert').filter({hasText:notice}).waitFor();
  if(mode!=='create-error')assert.equal((await count()).disposed,1,mode);
  assert.equal(await audio.count(),0,mode);
  assert.equal((await count()).created,0,mode);
  assert.equal(await record.isEnabled(),true,mode);
 }

 await open('discard-race');
 await record.click();
 await discard.click();
 await page.waitForTimeout(120);
 assert.equal(await audio.count(),0);
 assert.deepEqual(await count(),{opened:1,disposed:1,revoked:0,created:0,microphone:0,ended:0,stopCalls:1});
 await record.click();
 await page.evaluate(()=>window.unmountVoiceDraft());
 await page.waitForTimeout(120);
 assert.deepEqual(await count(),{opened:2,disposed:2,revoked:0,created:0,microphone:0,ended:0,stopCalls:2});

 assert.deepEqual(external,[]);
 assert.deepEqual(errors,[]);
 console.log('SD-055 generated voice draft: unavailable, record/play/discard, duration/size/empty/error, late events, cleanup and no egress passed.');
}finally{try{await browser?.close();}finally{await server.close();}}
