import assert from 'node:assert/strict';
import {test} from 'node:test';
import {localCallingDiagnosticDeadlineMs,runLocalCallingDiagnostics} from '../src/localCallingDiagnostics.ts';

function generatedSurface({offer='ok',codec='ok'}={}){
 const audit={peers:0,channels:0,offers:0,closed:0,channelCloses:0,encoders:0,decoders:0,frames:0,frameCloses:0,
  outputCloses:0,encoderCloses:0,decoderCloses:0,hints:0,transport:0};
 let deadline:()=>void,cleared=0,duration=0,now=0;
 const surface={
  isSecureContext:true,
  now:()=>{now+=7;return now},
  setTimeout(fn:()=>void,ms:number){deadline=fn;duration=ms;return 11;},
  clearTimeout(id:number){assert.equal(id,11);cleared++;},
  RTCPeerConnection:class {
   constructor(options:unknown){audit.peers++;assert.deepEqual(options,{iceServers:[]});}
   createDataChannel(name:string){assert.equal(name,'schoolday-local-diagnostic');audit.channels++;return {close(){audit.channelCloses++;}}}
   async createOffer(){
    audit.offers++;
    if(offer==='pending')return new Promise(()=>{});
    if(offer==='error')throw Error('Synthetic offer failed');
    return {type:'offer',sdp:'fixture-offer-data-never-returned'};
   }
   setLocalDescription(){assert.fail('Do not start ICE');}
   close(){audit.closed++}
  },
  VideoFrame:class {
   constructor(bytes:Uint8Array,config:{format:string,codedWidth:number,codedHeight:number,timestamp:number}){
    audit.frames++;assert.equal(bytes.byteLength,64*64*4);assert.deepEqual([...bytes.slice(0,4)],[50,100,150,255]);
    assert.deepEqual(config,{format:'RGBA',codedWidth:64,codedHeight:64,timestamp:0});
   }
   close(){audit.frameCloses++}
  },
  VideoEncoder:class {
   static async isConfigSupported(config:{codec:string,width:number,height:number}){
    assert.equal(config.codec,'vp8');assert.equal(config.width,64);assert.equal(config.height,64);
    return {supported:codec!=='missing'};
   }
  },
  WebTransport:class {constructor(){audit.transport++;assert.fail('No connection is permitted');}},
  mediaCapabilities:{
   async decodingInfo(config:MediaDecodingConfiguration){
    audit.hints++;assert.equal(config.type,'file');
    assert.equal(config.video?.contentType,'video/webm; codecs="vp8"');
    return {supported:true,smooth:false,powerEfficient:true,privateUnreturnedValue:'fixture-hidden'};
   },
  },
 };
 class Encoder {
  static isConfigSupported=surface.VideoEncoder.isConfigSupported;
  callbacks:any;
  constructor(callbacks:unknown){this.callbacks=callbacks;audit.encoders++;}
  configure(config:{codec:string}){assert.equal(config.codec,'vp8');}
  encode(_frame:unknown,opts:{keyFrame:boolean}){assert.equal(opts.keyFrame,true);this.callbacks.output({timestamp:0});}
  async flush(){
   if(codec==='pending')return new Promise(()=>{});
   if(codec==='error')throw Error('Synthetic encode failed');
  }
  close(){audit.encoderCloses++;}
 }
 class Decoder {
  static async isConfigSupported(config:{codec:string}){assert.equal(config.codec,'vp8');return {supported:true};}
  callbacks:any;
  constructor(callbacks:unknown){this.callbacks=callbacks;audit.decoders++;}
  configure(config:{codec:string}){assert.equal(config.codec,'vp8');}
  decode(chunk:{timestamp:number}){
   assert.equal(chunk.timestamp,0);
   this.callbacks.output({codedWidth:64,codedHeight:64,timestamp:0,close(){audit.outputCloses++;}});
  }
  async flush(){}
  close(){audit.decoderCloses++;}
 }
 return {audit,surface:{...surface,VideoEncoder:Encoder,VideoDecoder:Decoder},
  timeout:()=>deadline(),timer:()=>({duration,cleared})};
}

test('bounded local probes exercise one offer and one synthetic round trip, and release resources',async()=>{
 const f=generatedSurface(),result=await runLocalCallingDiagnostics(undefined,f.surface as never);
 assert.equal(result.canceled,false);
 assert.equal(result.webrtc.status,'passed');
 assert.equal(result.webcodecs.status,'passed');
 assert.equal(result.webTransportPresent,true);
 assert.deepEqual({...result.mediaCapabilities,elapsedMs:undefined},{
  status:'passed',elapsedMs:undefined,supported:true,smooth:false,powerEfficient:true,
 });
 for(const row of [result.webrtc,result.webcodecs,result.mediaCapabilities]){
  assert.equal(Number.isInteger(row.elapsedMs),true);
  assert.equal(row.elapsedMs!%10,0);
 }
 assert.doesNotMatch(JSON.stringify(result),/fixture-offer-data|fixture-hidden/);
 assert.deepEqual(f.audit,{peers:1,channels:1,offers:1,closed:1,channelCloses:1,encoders:1,decoders:1,frames:1,frameCloses:1,
  outputCloses:1,encoderCloses:1,decoderCloses:1,hints:1,transport:0});
 assert.deepEqual(f.timer(),{duration:localCallingDiagnosticDeadlineMs,cleared:1});
});

test('missing, insecure or unsupported features stay optional; errors do not retain resources',async()=>{
 const fallback=await runLocalCallingDiagnostics(undefined,{isSecureContext:true});
 assert.deepEqual(fallback,{canceled:false,webrtc:{status:'unavailable'},webcodecs:{status:'unavailable'},mediaCapabilities:{status:'unavailable'},webTransportPresent:false});
 const insecure=generatedSurface();
 const denied=await runLocalCallingDiagnostics(undefined,{...insecure.surface,isSecureContext:false} as never);
 assert.deepEqual(denied,fallback);
 assert.equal(insecure.audit.peers+insecure.audit.encoders+insecure.audit.hints,0);
 const unsupported=generatedSurface({codec:'missing'});
 assert.equal((await runLocalCallingDiagnostics(undefined,unsupported.surface as never)).webcodecs.status,'unavailable');
 assert.equal(unsupported.audit.encoders,0);
 const broken=generatedSurface({codec:'error',offer:'error'});
 const failed=await runLocalCallingDiagnostics(undefined,broken.surface as never);
 assert.equal(failed.webrtc.status,'failed');
 assert.equal(failed.webcodecs.status,'failed');
 assert.equal(broken.audit.closed,1);
 assert.equal(broken.audit.decoderCloses,1);
 assert.equal(broken.audit.encoderCloses,1);
 assert.equal(broken.audit.frameCloses,1);
});

test('deadline and explicit cancel close stalled peer and codec work without claiming results',async()=>{
 for(const abort of [false,true]){
  const f=generatedSurface({codec:'pending',offer:'pending'});
  const controller=new AbortController(),pending=runLocalCallingDiagnostics(controller.signal,f.surface as never);
  for(let i=0;i<10&&!f.audit.encoders;i++)await Promise.resolve();
  assert.equal(f.audit.encoders,1);
  if(abort)controller.abort();else f.timeout();
  const result=await pending;
  assert.equal(result.canceled,abort);
  assert.deepEqual(result.webrtc,{status:abort?'canceled':'timed-out'});
  assert.deepEqual(result.webcodecs,{status:abort?'canceled':'timed-out'});
  assert.equal(f.audit.closed,1);
  assert.equal(f.audit.channelCloses,1);
  assert.equal(f.audit.frameCloses,1);
  assert.equal(f.audit.encoderCloses,1);
  assert.equal(f.audit.decoderCloses,1);
  assert.equal(f.timer().cleared,1);
 }
});

test('an already canceled run creates no peer, frames, timers or media queries',async()=>{
 const f=generatedSurface(),controller=new AbortController();controller.abort();
 const result=await runLocalCallingDiagnostics(controller.signal,f.surface as never);
 assert.equal(result.canceled,true);
 assert.deepEqual(result.webrtc,{status:'canceled'});
 assert.deepEqual(result.webcodecs,{status:'canceled'});
 assert.deepEqual(result.mediaCapabilities,{status:'canceled'});
 assert.equal(Object.values(f.audit).reduce((a,b)=>a+b,0),0);
 assert.deepEqual(f.timer(),{duration:0,cleared:0});
});
