// Synthetic, injected recorder only. No microphone, upload or message API.
import {useLayoutEffect,useRef,useState} from 'react';

type OwnedRecorder={recorder:MediaRecorder;dispose:()=>void};
type Props={createRecorder?:()=>OwnedRecorder;maxDurationMs?:number;maxBytes?:number};
type Phase='idle'|'recording'|'finishing'|'ready'|'error';
type View={phase:Phase;notice:string;url?:string};
type Run=OwnedRecorder&{
 chunks:Blob[];size:number;finishing:boolean;durationTimer?:number;stopTimer?:number;
 onData:(event:BlobEvent)=>void;onStop:()=>void;onError:()=>void;
};
const idle='No local voice draft.';
const unavailable='Synthetic recording is unavailable.';
const failure='Could not finish the local voice draft.';
const tooLarge='Local voice draft is too large.';

function permitted(value:number,max:number):boolean{
 return Number.isSafeInteger(value)&&value>0&&value<=max;
}

export function VoiceDraftPreview({createRecorder,maxDurationMs=15000,maxBytes=1048576}:Props){
 const [view,setView]=useState<View>({phase:'idle',notice:idle});
 const active=useRef<Run|null>(null),urlRef=useRef<string|null>(null);
 const configured=!!createRecorder&&permitted(maxDurationMs,60000)&&permitted(maxBytes,4194304);

 function removeRun(run:Run,stop:boolean){
  if(active.current!==run)return;
  // Detach before stopping or disposing; either may emit late events.
  active.current=null;
  window.clearTimeout(run.durationTimer);
  window.clearTimeout(run.stopTimer);
  run.recorder.removeEventListener('dataavailable',run.onData);
  run.recorder.removeEventListener('stop',run.onStop);
  run.recorder.removeEventListener('error',run.onError);
  try{if(stop&&run.recorder.state!=='inactive')run.recorder.stop();}catch{}
  try{run.dispose();}catch{}
  run.chunks.length=0;
 }
 function removeUrl(){
  if(urlRef.current){URL.revokeObjectURL(urlRef.current);urlRef.current=null;}
 }
 useLayoutEffect(()=>()=>{if(active.current)removeRun(active.current,true);removeUrl();},[]);

 function reject(run:Run,notice:string){
  if(active.current!==run)return;
  removeRun(run,true);setView({phase:'error',notice});
 }
 function finish(run:Run){
  if(active.current!==run||run.finishing)return;
  run.finishing=true;
  window.clearTimeout(run.durationTimer);
  setView({phase:'finishing',notice:'Finishing local draft…'});
  run.stopTimer=window.setTimeout(()=>reject(run,failure),2000);
  try{run.recorder.stop();}catch{reject(run,failure);}
 }
 function record(){
  if(active.current)return;
  removeUrl();
  if(!configured||!createRecorder){setView({phase:'error',notice:unavailable});return;}
  let owned:OwnedRecorder;
  try{owned=createRecorder();}catch{setView({phase:'error',notice:unavailable});return;}
  const run:Run={
   ...owned,chunks:[],size:0,finishing:false,
   onData:event=>{
    if(active.current!==run)return;
    const data=event.data;
    if(!(data instanceof Blob)){reject(run,failure);return;}
    if(!data.size)return;
    if(data.size>maxBytes-run.size){reject(run,tooLarge);return;}
    run.chunks.push(data);run.size+=data.size;
   },
   onStop:()=>{
    if(active.current!==run)return;
    if(!run.size){reject(run,'No audio was recorded.');return;}
    try{
     const blob=new Blob(run.chunks,{type:run.recorder.mimeType||run.chunks[0]?.type||''});
     const url=URL.createObjectURL(blob);
     urlRef.current=url;
     removeRun(run,false);
     setView({phase:'ready',notice:'Local voice draft ready.',url});
    }catch{reject(run,failure);}
   },
   onError:()=>reject(run,failure),
  };
  active.current=run;
  setView({phase:'recording',notice:'Recording synthetic audio…'});
  try{
   run.recorder.addEventListener('dataavailable',run.onData);
   run.recorder.addEventListener('stop',run.onStop);
   run.recorder.addEventListener('error',run.onError);
   // MediaRecorder emits its final dataavailable before its stop event.
   run.durationTimer=window.setTimeout(()=>finish(run),maxDurationMs);
   run.recorder.start(Math.min(100,maxDurationMs));
  }catch{reject(run,failure);}
 }
 function discard(){
  if(active.current)removeRun(active.current,true);
  removeUrl();
  setView({phase:'idle',notice:'Local voice draft discarded.'});
 }
 const pending=view.phase==='recording'||view.phase==='finishing';

 return <main>
  <h1>Synthetic voice draft preview</h1>
  <p>Generated audio only. Drafts stay in this preview and are never sent or saved.</p>
  <p role={view.phase==='error'?'alert':'status'}>{configured||view.phase!=='idle'?view.notice:unavailable}</p>
  <button type="button" disabled={!configured||pending} onClick={record}>Record synthetic audio</button>
  <button type="button" disabled={view.phase!=='recording'} onClick={()=>{if(active.current)finish(active.current);}}>Finish recording</button>
  <button type="button" disabled={!pending&&view.phase!=='ready'} onClick={discard}>Discard draft</button>
  {view.phase==='ready'&&view.url&&<audio controls aria-label="Local voice draft" src={view.url}/>}
 </main>;
}
