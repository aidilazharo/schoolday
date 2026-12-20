import {useLayoutEffect,useRef,useState,type RefObject} from 'react';
import {browserCalling} from './browserCalling';
import {runLocalCallingDiagnostics} from './localCallingDiagnostics';

type Report=Awaited<ReturnType<typeof runLocalCallingDiagnostics>>;
type State={kind:'idle'|'running'|'canceled'|'failed'}|{kind:'finished';report:Report};
const summary={
 idle:'No diagnostics run.',
 running:'Running local diagnostics…',
 canceled:'Local diagnostics canceled.',
 failed:'Could not complete local diagnostics.',
 finished:'Local diagnostics finished.',
};
const outcome:Record<Report['webrtc']['status'],string>={
 passed:'Passed',unavailable:'Unavailable',failed:'Failed','timed-out':'Timed out',canceled:'Canceled',
};
const availability=(available:boolean)=>available?'Available':'Unavailable';
const hint=(value:boolean|undefined)=>value===true?'Yes':value===false?'No':'Not reported';

function DiagnosticResult({probe}:{probe:Report['webrtc']}){
 return <dd><span>{outcome[probe.status]}</span>{probe.status==='passed'&&typeof probe.elapsedMs==='number'&&
  Number.isFinite(probe.elapsedMs)&&probe.elapsedMs>=0&&
  <small>{probe.elapsedMs===0?' (under 10 ms)':' (about '+probe.elapsedMs+' ms)'}</small>}</dd>;
}

export function LocalCallingDiagnostics({blocked,activeRun}:{blocked:boolean;activeRun:RefObject<AbortController|null>}){
 const [state,setState]=useState<State>({kind:'idle'});
 const owned=useRef<AbortController|null>(null);
 const support=browserCalling();

 useLayoutEffect(()=>()=>{
  const current=owned.current;
  owned.current=null;
  if(activeRun.current===current)activeRun.current=null;
  current?.abort();
 },[activeRun]);

 async function run(){
  if(blocked||owned.current||activeRun.current)return;
  const controller=new AbortController();
  owned.current=controller;activeRun.current=controller;setState({kind:'running'});
  function release(){
   if(owned.current===controller)owned.current=null;
   if(activeRun.current===controller)activeRun.current=null;
  }
  const canceled=()=>{
   if(owned.current!==controller)return;
   release();setState({kind:'canceled'});
  };
  controller.signal.addEventListener('abort',canceled,{once:true});
  try{
   const report=await runLocalCallingDiagnostics(controller.signal);
   if(owned.current!==controller)return;
   release();setState(report.canceled?{kind:'canceled'}:{kind:'finished',report});
  }catch{
   if(owned.current===controller){
    release();setState(controller.signal.aborted?{kind:'canceled'}:{kind:'failed'});
   }
  }finally{controller.signal.removeEventListener('abort',canceled);}
 }

 return <section aria-label="Local calling diagnostics">
  <h3>Local calling diagnostics</h3>
  <p>Optional. Runs browser-local tests with generated data only. It does not request camera or microphone access, contact a relay, transfer data over the network, or save a report.</p>
  <dl>
   <dt>WebRTC calling APIs</dt><dd>{availability(!support.unavailable)}</dd>
   <dt>WebTransport interface</dt><dd>{availability(support.webTransport)} (presence only; not used for calling)</dd>
   <dt>WebCodecs APIs</dt><dd>{availability(support.webCodecs)}</dd>
   <dt>Media Capabilities API</dt><dd>{availability(support.decodeProbe)}</dd>
  </dl>
  <div className="call-actions">
   <button type="button" disabled={blocked||state.kind==='running'} onClick={()=>void run()}>Run local diagnostics</button>
   <button type="button" disabled={state.kind!=='running'} onClick={()=>owned.current?.abort()}>Cancel diagnostics</button>
  </div>
  <p role={state.kind==='failed'?'alert':'status'}>{summary[state.kind]}</p>
  {state.kind==='finished'&&<>
   <dl>
    <dt>Local WebRTC offer test</dt><DiagnosticResult probe={state.report.webrtc}/>
    <dt>Local WebCodecs test</dt><DiagnosticResult probe={state.report.webcodecs}/>
    <dt>Media Capabilities report</dt><DiagnosticResult probe={state.report.mediaCapabilities}/>
   </dl>
   {state.report.mediaCapabilities.status==='passed'&&<p>
    Browser-reported support: {hint(state.report.mediaCapabilities.supported)}; smoothness: {hint(state.report.mediaCapabilities.smooth)}; power efficiency: {hint(state.report.mediaCapabilities.powerEfficient)}.
   </p>}
   <p>Times are approximate for these local checks only. These checks do not verify a connection, camera or microphone access, call quality, or hardware acceleration.</p>
  </>}
 </section>;
}
