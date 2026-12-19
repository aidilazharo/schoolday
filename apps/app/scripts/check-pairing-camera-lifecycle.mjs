// Synthetic browser fixture. No real camera, private pairing key, or server call.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const path='/__sd-camera-fixture';
const entry=path+'.js';
const moduleId='\0sd-camera-fixture';
const server=await createServer({
 mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{name:'synthetic-pairing-qr-scanner',
  configureServer(vite){
   vite.middlewares.use((req,res,next)=>{
    if(req.url!==path)return next();
    res.setHeader('content-type','text/html');
    res.end('<!doctype html><title>Fictional camera fixture</title><div id="root"></div><script type="module" src="'+entry+'"></script>');
   });
  },
  resolveId(id){if(id===entry)return moduleId},
  load(id){if(id===moduleId)return `
   import {createElement,useState} from 'react';
   import {createRoot} from 'react-dom/client';
   import {PairingQrScanner} from '/src/PairingQrScanner.tsx';
   let visibility='visible',mode='stream',mediaFinish=null,decodeFinish=null,latestTrack=null;
   const stats={requests:0,stops:0,decoded:0,delivered:0,audioRequested:false};
   const stream=()=>{
    const fake=new MediaStream();
    const track=new EventTarget();
    track.readyState=mode==='already-ended'?'ended':'live';
    track.stop=()=>{stats.stops++;track.readyState='ended'};
    latestTrack=track;
    Object.defineProperty(fake,'getTracks',{value:()=>[track]});
    return fake;
   };
   Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>visibility});
   let holdPlayback=false,finishPlayback=null;
   Object.defineProperty(HTMLMediaElement.prototype,'play',{configurable:true,value:async()=>{
    if(holdPlayback)await new Promise(resolve=>{finishPlayback=resolve});
   }});
   Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{
    async getUserMedia(options){
     stats.requests++;stats.audioRequested||=options.audio!==false;
     if(mode==='denied')throw new DOMException('Synthetic denial','NotAllowedError');
     if(mode==='pending')await new Promise(resolve=>{mediaFinish=resolve});
     return stream();
    }
   }});
   globalThis.BarcodeDetector=class{
    async detect(){
     stats.decoded++;
     return new Promise(resolve=>{decodeFinish=resolve});
    }
   };
   let staleDecode=null;
   window.fixture={stats:()=>({...stats}),mode:value=>{mode=value},
    holdPreview(value){holdPlayback=value},
    waitingPreview(){return finishPlayback!==null},
    releasePreview(){const done=finishPlayback;finishPlayback=null;done()},
    visibility(value){visibility=value;document.dispatchEvent(new Event('visibilitychange'))},
    hidePage(){window.dispatchEvent(new Event('pagehide'))},
    endTrack(){latestTrack.readyState='ended';latestTrack.dispatchEvent(new Event('ended'))},
    releaseMedia(){const done=mediaFinish;mediaFinish=null;done()},
    holdDecode(){staleDecode=decodeFinish;decodeFinish=null},
    finishScan(stale=false){
     const done=stale?staleDecode:decodeFinish;
     if(stale)staleDecode=null;else decodeFinish=null;
     done([{rawValue:'00000000-0000-0000-0000-000000000000.'+'a'.repeat(64)}]);
    },
   };
   function Host(){
    const [disabled,setDisabled]=useState(false),[mounted,setMounted]=useState(true);
    window.fixture.disable=setDisabled;window.fixture.mount=setMounted;
    return mounted?createElement(PairingQrScanner,{disabled,onCode(){stats.delivered++}}):null;
   }
   createRoot(document.getElementById('root')).render(createElement(Host));
  `},
 }],
});
let browser;
try{
 await server.listen();
 const origin=new URL(server.resolvedUrls.local[0]);
 browser=await chromium.launch({executablePath:process.env.SCHOOLDAY_TEST_CHROMIUM||undefined});
 const context=await browser.newContext({serviceWorkers:'block'});
 const outbound=[],errors=[];
 await context.route('**/*',route=>{
  if(new URL(route.request().url()).origin===origin.origin)return route.continue();
  outbound.push(route.request().url());return route.abort();
 });
 const page=await context.newPage();
 page.setDefaultTimeout(10_000);
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(new URL(path,origin).href);
 const scan=page.getByRole('button',{name:'Scan private pairing QR'});
 const stop=page.getByRole('button',{name:'Stop camera'});
 const stats=()=>page.evaluate(()=>window.fixture.stats());
 await scan.waitFor();
 assert.deepEqual(await stats(),{requests:0,stops:0,decoded:0,delivered:0,audioRequested:false});

 await scan.click();
 await page.waitForFunction(()=>window.fixture.stats().decoded===1);
 await page.evaluate(()=>window.fixture.visibility('hidden'));
 await stop.waitFor({state:'detached'});
 await page.evaluate(()=>window.fixture.finishScan());
 assert.deepEqual(await stats(),{requests:1,stops:1,decoded:1,delivered:0,audioRequested:false});
 await page.evaluate(()=>window.fixture.visibility('visible'));
 assert.equal((await stats()).requests,1,'Returning to the page must not restart the camera');

 await page.evaluate(()=>window.fixture.mode('pending'));
 await scan.click();
 await page.waitForFunction(()=>window.fixture.stats().requests===2);
 await page.evaluate(()=>window.fixture.disable(true));
 await stop.waitFor({state:'detached'});
 await page.evaluate(()=>window.fixture.releaseMedia());
 await page.waitForFunction(()=>window.fixture.stats().stops===2);
 assert.equal((await stats()).decoded,1,'The late camera stream must never be used');

 await page.evaluate(()=>{window.fixture.disable(false);window.fixture.mode('denied')});
 await scan.click();
 await page.getByRole('status').filter({hasText:'Camera unavailable or permission denied'}).waitFor();
 assert.equal((await stats()).stops,2);

 await page.evaluate(()=>window.fixture.mode('stream'));
 await scan.click();
 await page.waitForFunction(()=>window.fixture.stats().decoded===2);
 await page.evaluate(()=>window.fixture.hidePage());
 await stop.waitFor({state:'detached'});
 await page.evaluate(()=>window.fixture.finishScan());
 assert.deepEqual(await stats(),{requests:4,stops:3,decoded:2,delivered:0,audioRequested:false});

 await scan.click();
 await page.waitForFunction(()=>window.fixture.stats().decoded===3);
 await page.evaluate(()=>window.fixture.mount(false));
 await scan.waitFor({state:'detached'});
 assert.equal((await stats()).stops,4);

 // Explicitly starting a fresh scan still returns the code for manual review.
 await page.evaluate(()=>window.fixture.mount(true));
 await scan.click();
 await page.waitForFunction(()=>window.fixture.stats().decoded===4);
 await page.evaluate(()=>window.fixture.finishScan());
 await page.getByRole('status').filter({hasText:'Code scanned. Review it before joining.'}).waitFor();
 assert.deepEqual(await stats(),{requests:6,stops:5,decoded:4,delivered:1,audioRequested:false});


 // Revocation or device loss invalidates an in-flight decode and never
 // prompts again until the user explicitly chooses to retry.
 const interrupted=page.getByRole('status').filter({hasText:'Camera access ended.'});
 await scan.click();
 await page.waitForFunction(()=>window.fixture.stats().decoded===5);
 await page.evaluate(()=>window.fixture.endTrack());
 await interrupted.waitFor({timeout:2500});
 await stop.waitFor({state:'detached'});
 await page.evaluate(()=>window.fixture.finishScan());
 assert.deepEqual(await stats(),{requests:7,stops:6,decoded:5,delivered:1,audioRequested:false});
 assert.equal(await page.locator('video').evaluate(video=>video.srcObject),null);

 // A track that ended before the stream reached the component cannot
 // enqueue a frame, even though the browser already emitted the event.
 await page.evaluate(()=>window.fixture.mode('already-ended'));
 await scan.click();
 await interrupted.waitFor();
 assert.deepEqual(await stats(),{requests:8,stops:7,decoded:5,delivered:1,audioRequested:false});
 await page.evaluate(()=>window.fixture.mode('stream'));
 await scan.click();
 await page.waitForFunction(()=>window.fixture.stats().decoded===6);
 await page.evaluate(()=>window.fixture.finishScan());
 await page.getByRole('status').filter({hasText:'Code scanned. Review it before joining.'}).waitFor();
 assert.deepEqual(await stats(),{requests:9,stops:8,decoded:6,delivered:2,audioRequested:false});

 // The live browser can return a track but never begin playback.
 await page.clock.install();
 await page.evaluate(()=>window.fixture.holdPreview(true));
 await scan.click();
 await page.waitForFunction(()=>window.fixture.waitingPreview());
 await page.clock.fastForward(10001);
 await page.getByRole('status').filter({hasText:'Camera preview did not start.'}).waitFor({timeout:3000});
 await stop.waitFor({state:'detached'});
 assert.deepEqual(await stats(),{requests:10,stops:9,decoded:6,delivered:2,audioRequested:false});
 assert.equal(await page.locator('video').evaluate(video=>video.srcObject),null);

 // Late playback from the old stream is ignored after the user retries.
 await page.evaluate(()=>window.fixture.holdPreview(false));
 await scan.click();
 await page.waitForFunction(()=>window.fixture.stats().decoded===7);
 await page.evaluate(()=>window.fixture.releasePreview());
 await page.evaluate(()=>window.fixture.finishScan());
 await page.getByRole('status').filter({hasText:'Code scanned. Review it before joining.'}).waitFor();
 assert.deepEqual(await stats(),{requests:11,stops:10,decoded:7,delivered:3,audioRequested:false});

 // A detector promise may never settle. Release independently of frame polling.
 await scan.click();
 await page.waitForFunction(()=>window.fixture.stats().decoded===8);
 await page.evaluate(()=>window.fixture.holdDecode());
 await page.clock.fastForward(60001);
 await page.getByRole('status').filter({hasText:'Scan timed out.'}).waitFor({timeout:3000});
 await stop.waitFor({state:'detached'});
 assert.equal(await page.locator('video').evaluate(video=>video.srcObject),null);
 assert.deepEqual(await stats(),{requests:12,stops:11,decoded:8,delivered:3,audioRequested:false});

 await scan.click();
 await page.waitForFunction(()=>window.fixture.stats().decoded===9);
 await page.evaluate(()=>window.fixture.finishScan(true));
 assert.deepEqual(await stats(),{requests:13,stops:11,decoded:9,delivered:3,audioRequested:false});
 await page.evaluate(()=>window.fixture.finishScan());
 await page.getByRole('status').filter({hasText:'Code scanned. Review it before joining.'}).waitFor();
 assert.deepEqual(await stats(),{requests:13,stops:12,decoded:9,delivered:4,audioRequested:false});

 // A browser permission request can stay unresolved indefinitely. End
 // our wait, allow an explicit retry and release the late stream unused.
 await page.evaluate(()=>window.fixture.mode('pending'));
 await scan.click();
 await page.waitForFunction(()=>window.fixture.stats().requests===14);
 await page.clock.fastForward(30001);
 await page.getByRole('status').filter({hasText:'Camera request timed out.'}).waitFor({timeout:3000});
 await stop.waitFor({state:'detached'});
 assert.equal(await page.locator('video').evaluate(video=>video.srcObject),null);
 assert.deepEqual(await stats(),{requests:14,stops:12,decoded:9,delivered:4,audioRequested:false});
 await page.evaluate(()=>window.fixture.mode('stream'));
 await scan.click();
 await page.waitForFunction(()=>window.fixture.stats().decoded===10);
 await page.evaluate(()=>window.fixture.releaseMedia());
 await page.waitForFunction(()=>window.fixture.stats().stops===13);
 assert.equal(await page.locator('video').evaluate(video=>video.srcObject!==null),true);
 await page.evaluate(()=>window.fixture.finishScan());
 await page.getByRole('status').filter({hasText:'Code scanned. Review it before joining.'}).waitFor();
 assert.deepEqual(await stats(),{requests:15,stops:14,decoded:10,delivered:5,audioRequested:false});

 assert.deepEqual(outbound,[]);
 assert.deepEqual(errors,[]);
 console.log('Synthetic QR camera passed: explicit request, denial, hidden tab, disabled pending stream, pagehide, unmount, camera interruption, request, preview and decode deadlines, and explicit recovery.');
}finally{
 await browser?.close();
 await server.close();
}
