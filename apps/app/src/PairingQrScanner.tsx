import {useEffect,useLayoutEffect,useRef,useState} from 'react';
type Detector={detect(source:HTMLVideoElement|ImageBitmap):Promise<{rawValue:string}[]>};
type DetectorConstructor=new(options:{formats:string[]})=>Detector;
const CAMERA_REQUEST_TIMEOUT_MS=30_000,PREVIEW_START_TIMEOUT_MS=10_000,SCAN_TIMEOUT_MS=60_000;
const detectorClass=()=> (globalThis as typeof globalThis & {BarcodeDetector?:DetectorConstructor}).BarcodeDetector;
const valid=(value:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[0-9a-f]{64}$/i.test(value.trim());
export function PairingQrScanner({disabled,onCode}:{disabled:boolean;onCode:(code:string)=>void}){
 const video=useRef<HTMLVideoElement>(null),stream=useRef<MediaStream|null>(null),generation=useRef(0),alive=useRef(true),timer=useRef<number|null>(null),scanDeadlineTimer=useRef<number|null>(null),running=useRef(false);
 const removeTrackListeners=useRef<(()=>void)|null>(null);
 const [active,setActive]=useState(false),[notice,setNotice]=useState('');
 function release(){running.current=false;generation.current++;if(timer.current!==null){clearTimeout(timer.current);timer.current=null}if(scanDeadlineTimer.current!==null){clearTimeout(scanDeadlineTimer.current);scanDeadlineTimer.current=null}removeTrackListeners.current?.();removeTrackListeners.current=null;stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;if(video.current)video.current.srcObject=null}
 function stop(){release();setActive(false)}
 function stopForContext(){
  if(!running.current)return;
  stop();setNotice('Camera stopped. Start another scan or paste the code.');
 }
 useEffect(()=>{
  alive.current=true;
  const onVisibility=()=>{if(document.visibilityState!=='visible')stopForContext()};
  document.addEventListener('visibilitychange',onVisibility);
  window.addEventListener('pagehide',stopForContext);
  return()=>{
   alive.current=false;
   document.removeEventListener('visibilitychange',onVisibility);
   window.removeEventListener('pagehide',stopForContext);
   release();
  };
 },[]);
 useLayoutEffect(()=>{if(disabled)stopForContext()},[disabled]);
 async function start(){
  if(disabled||running.current||document.visibilityState!=='visible')return;
  const C=detectorClass();if(!C||!navigator.mediaDevices?.getUserMedia||!window.isSecureContext){setNotice('Live QR scanning is not supported in this browser. Paste the private pairing code.');return}
  release();const run=generation.current;running.current=true;setNotice('');setActive(true);
  try{
   const detector=new C({formats:['qr_code']});
   // The browser owns its permission dialog; ending our wait does not dismiss it.
   timer.current=window.setTimeout(()=>{
    if(!alive.current||run!==generation.current)return;
    stop();setNotice('Camera request timed out. Close any browser camera prompt, then retry or paste the code.');
   },CAMERA_REQUEST_TIMEOUT_MS);
   const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
   if(!alive.current||run!==generation.current){media.getTracks().forEach(t=>t.stop());return}
   if(timer.current!==null){clearTimeout(timer.current);timer.current=null}
   if(document.visibilityState!=='visible'){media.getTracks().forEach(t=>t.stop());stopForContext();return}
   stream.current=media;const element=video.current;if(!element)throw Error('Camera unavailable');
   const tracks=media.getTracks();
   function onTrackEnded(){
    if(!alive.current||run!==generation.current)return;
    stop();setNotice('Camera access ended. Start another scan or paste the code.');
   }
   for(const track of tracks)track.addEventListener('ended',onTrackEnded);
   removeTrackListeners.current=()=>{for(const track of tracks)track.removeEventListener('ended',onTrackEnded)};
   if(tracks.some(track=>track.readyState==='ended')){onTrackEnded();return}
   element.srcObject=media;
   timer.current=window.setTimeout(()=>{
    if(!alive.current||run!==generation.current)return;
    stop();setNotice('Camera preview did not start. Try again or paste the code.');
   },PREVIEW_START_TIMEOUT_MS);
   await element.play();
   // An older playback promise must not clear the timer of a newer scan.
   if(!alive.current||run!==generation.current)return;
   if(timer.current!==null){clearTimeout(timer.current);timer.current=null}
   const deadline=performance.now()+SCAN_TIMEOUT_MS;
   function expire(){
    if(!alive.current||run!==generation.current)return;
    stop();setNotice('Scan timed out. Retry or paste the code.');
   }
   // Frame detection may never settle, so the camera deadline must run separately.
   scanDeadlineTimer.current=window.setTimeout(expire,SCAN_TIMEOUT_MS);
   async function scan(){
    if(!alive.current||run!==generation.current)return;
    if(performance.now()>=deadline){expire();return}
    try{const values=await detector.detect(element!);if(!alive.current||run!==generation.current)return;
     if(performance.now()>=deadline){expire();return}
     if(document.visibilityState!=='visible'){stopForContext();return}
     const code=values.find(v=>valid(v.rawValue))?.rawValue;
     if(code){stop();onCode(code.trim().toLowerCase());setNotice('Code scanned. Review it before joining.');return}
    }catch{if(!alive.current||run!==generation.current)return}
    timer.current=window.setTimeout(()=>void scan(),250);
   }
   void scan();
  }catch{if(alive.current&&run===generation.current){stop();setNotice('Camera unavailable or permission denied. Check browser site settings or paste the code.')}}
 }
 return <div><button type="button" disabled={disabled||active||!detectorClass()} onClick={()=>void start()}>Scan private pairing QR</button>{!detectorClass()&&<small>QR scanning is not supported in this browser. Paste the code instead.</small>}<video ref={video} hidden={!active} muted playsInline style={{width:'100%',maxHeight:240}}/>{active&&<button type="button" onClick={stop}>Stop camera</button>}{notice&&<p role="status">{notice}</p>}</div>
}
