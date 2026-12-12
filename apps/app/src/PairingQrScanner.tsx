import {useEffect,useRef,useState} from 'react';
type Detector={detect(source:HTMLVideoElement|ImageBitmap):Promise<{rawValue:string}[]>};
type DetectorConstructor=new(options:{formats:string[]})=>Detector;
const detectorClass=()=> (globalThis as typeof globalThis & {BarcodeDetector?:DetectorConstructor}).BarcodeDetector;
const valid=(value:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[0-9a-f]{64}$/i.test(value.trim());
export function PairingQrScanner({disabled,onCode}:{disabled:boolean;onCode:(code:string)=>void}){
 const video=useRef<HTMLVideoElement>(null),stream=useRef<MediaStream|null>(null),generation=useRef(0),alive=useRef(true),timer=useRef<number|null>(null);
 const [active,setActive]=useState(false),[notice,setNotice]=useState('');
 function release(){generation.current++;if(timer.current!==null){clearTimeout(timer.current);timer.current=null}stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;if(video.current)video.current.srcObject=null}
 function stop(){release();setActive(false)}
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;release()}},[]);
 async function start(){
  const C=detectorClass();if(!C||!navigator.mediaDevices?.getUserMedia||!window.isSecureContext){setNotice('Live QR scanning is not supported in this browser. Paste the private pairing code.');return}
  release();const run=generation.current;setNotice('');setActive(true);
  try{
   const detector=new C({formats:['qr_code']});
   const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
   if(!alive.current||run!==generation.current){media.getTracks().forEach(t=>t.stop());return}
   stream.current=media;const element=video.current;if(!element)throw Error('Camera unavailable');
   element.srcObject=media;await element.play();const deadline=Date.now()+60000;
   async function scan(){
    if(!alive.current||run!==generation.current)return;
    if(Date.now()>deadline){stop();setNotice('Scan timed out. Retry or paste the code.');return}
    try{const values=await detector.detect(element!);if(!alive.current||run!==generation.current)return;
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
