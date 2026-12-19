import {browserCalling} from './browserCalling.ts';

export type LocalCallingDiagnosticStatus='passed'|'unavailable'|'failed'|'timed-out'|'canceled';
type Probe={status:LocalCallingDiagnosticStatus;elapsedMs?:number};
type DecodeProbe=Probe&{supported?:boolean;smooth?:boolean;powerEfficient?:boolean};
export type LocalCallingDiagnostics={
 canceled:boolean;webrtc:Probe;webcodecs:Probe;mediaCapabilities:DecodeProbe;webTransportPresent:boolean;
};
type Timer=ReturnType<typeof globalThis.setTimeout>;
export type LocalCallingSurface={
 isSecureContext?:boolean;
 RTCPeerConnection?:typeof RTCPeerConnection;VideoEncoder?:typeof VideoEncoder;
 VideoDecoder?:typeof VideoDecoder;VideoFrame?:typeof VideoFrame;WebTransport?:unknown;
 navigator?:{mediaCapabilities?:Pick<MediaCapabilities,'decodingInfo'>};
 mediaCapabilities?:Pick<MediaCapabilities,'decodingInfo'>;
 setTimeout?:(callback:()=>void,delay:number)=>Timer;clearTimeout?:(timer:Timer)=>void;
 now?:()=>number;
};

export const localCallingDiagnosticDeadlineMs=2500;
const width=64,height=64,codec='vp8';
function dispose(cleanup:()=>void){
 try{cleanup()}catch{/* A previously closed resource needs no further action. */}
}

export async function runLocalCallingDiagnostics(signal?:AbortSignal,surface:LocalCallingSurface=globalThis):Promise<LocalCallingDiagnostics>{
 const capabilities=browserCalling({
  isSecureContext:surface.isSecureContext,WebTransport:surface.WebTransport,
  VideoEncoder:surface.VideoEncoder,VideoDecoder:surface.VideoDecoder,
  navigator:{mediaCapabilities:surface.mediaCapabilities??surface.navigator?.mediaCapabilities},
 });
 const lifetime=new AbortController();
 const interrupted=()=>'canceled'===lifetime.signal.reason?'canceled':'timed-out';
 const cancel=()=>lifetime.abort('canceled');
 if(signal?.aborted)cancel();
 else signal?.addEventListener('abort',cancel,{once:true});
 const set=(callback:()=>void,delay:number)=>surface.setTimeout?surface.setTimeout(callback,delay):globalThis.setTimeout(callback,delay);
 const clear=(timer:Timer)=>surface.clearTimeout?surface.clearTimeout(timer):globalThis.clearTimeout(timer);
 const now=()=>surface.now?surface.now():globalThis.performance.now();
 const timer=lifetime.signal.aborted?undefined:set(()=>lifetime.abort('timed-out'),localCallingDiagnosticDeadlineMs);

 // A shared deadline bounds all parallel probes; each owns its resources.
 // Late promise completion cannot revive a canceled operation or access UI.
 function probe(run:(own:(cleanup:()=>void)=>void)=>Promise<DecodeProbe>):Promise<DecodeProbe>{
  if(lifetime.signal.aborted)return Promise.resolve({status:interrupted()});
  const started=now();
  return new Promise(resolve=>{
   const cleanup:Array<()=>void>=[];
   let done=false;
   const finish=(result:DecodeProbe)=>{
    if(done)return;
    done=true;
    lifetime.signal.removeEventListener('abort',stop);
    cleanup.reverse().forEach(dispose);
    // A coarse local duration (rounded to 10 ms), not network or hardware performance.
    resolve(result.status==='passed'?{...result,elapsedMs:Math.max(0,Math.round((now()-started)/10)*10)}:result);
   };
   const stop=()=>finish({status:interrupted()});
   lifetime.signal.addEventListener('abort',stop,{once:true});
   void run(close=>{if(done)dispose(close);else cleanup.push(close)})
    .then(finish,()=>finish({status:'failed'}));
  });
 }

 try{
  const [webrtc,webcodecs,mediaCapabilities]=await Promise.all([
   probe(async own=>{
    if(!surface.isSecureContext||typeof surface.RTCPeerConnection!=='function')return {status:'unavailable'};
    const peer=new surface.RTCPeerConnection({iceServers:[]});
    own(()=>peer.close());
    const channel=peer.createDataChannel('schoolday-local-diagnostic');
    own(()=>channel.close());
    // Creating a local offer does not set a description or start ICE.
    const offer=await peer.createOffer();
    return {status:offer.type==='offer'&&typeof offer.sdp==='string'&&offer.sdp.length>0?'passed':'failed'};
   }),
   probe(async own=>{
    const Encoder=surface.VideoEncoder,Decoder=surface.VideoDecoder,Frame=surface.VideoFrame;
    if(!capabilities.webCodecs||!Encoder||!Decoder||typeof Frame!=='function'||
     typeof Encoder.isConfigSupported!=='function'||typeof Decoder.isConfigSupported!=='function')return {status:'unavailable'};
    const encode:VideoEncoderConfig={codec,width,height,bitrate:100000,framerate:30};
    const decode:VideoDecoderConfig={codec,codedWidth:width,codedHeight:height};
    const [encoding,decoding]=await Promise.all([Encoder.isConfigSupported(encode),Decoder.isConfigSupported(decode)]);
    if(lifetime.signal.aborted)return {status:interrupted()};
    if(!encoding.supported||!decoding.supported)return {status:'unavailable'};
    let failed=false,encoded=0,decoded=0;
    const decoder=new Decoder({
     output(frame){
      try{
       if(!lifetime.signal.aborted&&frame.codedWidth===width&&frame.codedHeight===height&&frame.timestamp===0)decoded++;
      }finally{frame.close();}
     },
     error(){failed=true;},
    });
    own(()=>decoder.close());
    decoder.configure(decode);
    const encoder=new Encoder({
     output(chunk){
      if(lifetime.signal.aborted||failed)return;
      try{decoder.decode(chunk);encoded++}catch{failed=true;}
     },
     error(){failed=true;},
    });
    own(()=>encoder.close());
    encoder.configure(encode);
    const rgba=new Uint8Array(width*height*4);
    for(let i=0;i<rgba.length;i+=4){rgba[i]=50;rgba[i+1]=100;rgba[i+2]=150;rgba[i+3]=255;}
    const frame=new Frame(rgba,{format:'RGBA',codedWidth:width,codedHeight:height,timestamp:0});
    try{encoder.encode(frame,{keyFrame:true});}finally{frame.close();}
    await encoder.flush();
    if(lifetime.signal.aborted)return {status:interrupted()};
    if(failed||encoded!==1)return {status:'failed'};
    await decoder.flush();
    return {status:!failed&&decoded===1?'passed':'failed'};
   }),
   probe(async()=>{
    const media=surface.mediaCapabilities??surface.navigator?.mediaCapabilities;
    if(!capabilities.decodeProbe||!media)return {status:'unavailable'};
    const report=await media.decodingInfo({
     type:'file',video:{contentType:'video/webm; codecs="vp8"',width,height,bitrate:100000,framerate:30},
    });
    return {status:'passed',supported:report.supported===true,smooth:report.smooth===true,powerEfficient:report.powerEfficient===true};
   }),
  ]);
  return {canceled:lifetime.signal.aborted&&interrupted()==='canceled',webrtc,webcodecs,mediaCapabilities,webTransportPresent:capabilities.webTransport};
 }finally{
  if(timer!==undefined)clear(timer);
  signal?.removeEventListener('abort',cancel);
 }
}
