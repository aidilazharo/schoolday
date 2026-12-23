import {useEffect,useRef,useState} from 'react';
import QRCode from 'qrcode';

type Request=<T>(path:string,body?:object,token?:string,expectedAccount?:string)=>Promise<T>;
type Attempt={challenge:string;expiresAt:number};
type Device={id:string;expiresAt:number;state:'approved'|'linked'};
const root='/v1/auth/device-link/';
const pattern=/^[a-f0-9]{64}$/;
function validAttempt(value:Attempt):boolean{return typeof value?.challenge==='string'&&pattern.test(value.challenge)&&Number.isSafeInteger(value.expiresAt)&&value.expiresAt>Date.now()&&value.expiresAt<=Date.now()+125000}
function validDevices(value:unknown):value is Device[]{return Array.isArray(value)&&value.length<=200&&value.every(d=>typeof d?.id==='string'&&pattern.test(d.id)&&Number.isSafeInteger(d.expiresAt)&&['approved','linked'].includes(d.state))&&new Set(value.map(d=>d.id)).size===value.length}
export function WebDeviceLogin({request,enabled,onExit,onSignedIn}:{request:Request;enabled:boolean;onExit:()=>void;onSignedIn:(expectedEmail:string)=>Promise<void>}){
 const [email,setEmail]=useState(''),[attempt,setAttempt]=useState<Attempt|null>(null),[qr,setQr]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[approved,setApproved]=useState(false),[remaining,setRemaining]=useState(0);
 const generation=useRef(0),active=useRef(true),operation=useRef(false),enabledRef=useRef(enabled);
 enabledRef.current=enabled;
 useEffect(()=>{active.current=true;return()=>{active.current=false;generation.current++}},[]);
 useEffect(()=>{if(!enabled){generation.current++;setAttempt(null);setApproved(false);setQr('');setNotice('Device linking changed. Start a new request or return to email sign-in.')}},[enabled]);
 async function start(){
  if(operation.current||!enabled)return;operation.current=true;const current=++generation.current;setBusy(true);setNotice('');setQr('');setApproved(false);setAttempt(null);
  try{
   const a=await request<Attempt>(root+'start',{email:email.trim()});
   if(!validAttempt(a))throw Error();
   const data=await QRCode.toDataURL('schoolday-device-link:v1:'+a.challenge,{errorCorrectionLevel:'M',width:220,margin:2});
   if(active.current&&enabledRef.current&&generation.current===current){setAttempt(a);setQr(data);setRemaining(Math.ceil((a.expiresAt-Date.now())/1000));setNotice('Approve on a separate signed-in device.')}
  }catch{if(active.current&&generation.current===current)setNotice('Unable to start. Try again or use email sign-in.')}
  finally{operation.current=false;if(active.current)setBusy(false)}
 }
 useEffect(()=>{
  if(!attempt||approved||!enabled)return;
  let stopped=false,timer:number|undefined,checking=false;
  const current=generation.current;
  function eligible(){return !stopped&&active.current&&generation.current===current}
  async function check(){
   if(!eligible()||checking)return;
   const seconds=Math.max(0,Math.ceil((attempt!.expiresAt-Date.now())/1000));setRemaining(seconds);
   if(seconds===0){setNotice('This code expired. Refresh it to continue.');setQr('');return}
   checking=true;
   try{
    const value=await request<{state:string;expiresAt:number}>(root+'status',{challenge:attempt!.challenge});
    if(!eligible())return;
    if(value.state==='approved'&&value.expiresAt===attempt!.expiresAt){setApproved(true);setNotice('Approved. Select Sign in to continue.');return}
    if(value.state!=='pending'||value.expiresAt!==attempt!.expiresAt)throw Error();
   }catch{if(eligible())setNotice('Unable to check approval. Refresh if this continues.')}
   finally{checking=false}
   if(eligible())timer=window.setTimeout(check,3000);
  }
  void check();
  return()=>{stopped=true;if(timer!==undefined)window.clearTimeout(timer)}
 },[attempt,approved,request,enabled]);
 useEffect(()=>{if(!approved||!attempt)return;const id=window.setInterval(()=>{const seconds=Math.max(0,Math.ceil((attempt.expiresAt-Date.now())/1000));setRemaining(seconds);if(!seconds){setApproved(false);setQr('');setNotice('This code expired. Refresh it to continue.')}},1000);return()=>window.clearInterval(id)},[approved,attempt]);
 async function exit(){
  if(operation.current)return;operation.current=true;generation.current++;setBusy(true);
  try{if(attempt){const result=await request<{cancelled:boolean}>(root+'cancel',{challenge:attempt.challenge});if(result.cancelled!==true)throw Error()}if(active.current)onExit()}
  catch{if(active.current){setNotice('Could not cancel. Retry, or wait for the code to expire.');if(attempt&&attempt.expiresAt<=Date.now())onExit()}}
  finally{operation.current=false;if(active.current)setBusy(false)}
 }
 async function redeem(){
  if(operation.current||!enabled||!attempt||!approved||attempt.expiresAt<=Date.now())return;
  operation.current=true;const current=++generation.current;setBusy(true);setQr('');
  try{
   const result=await request<{token:string;expiresAt:number}>(root+'redeem',{challenge:attempt.challenge});
   if(result.token!=='cookie'||!Number.isSafeInteger(result.expiresAt)||result.expiresAt<=Date.now())throw Error();
   if(active.current&&enabledRef.current&&generation.current===current)await onSignedIn(email.trim().toLowerCase());
  }catch{if(active.current&&generation.current===current){setApproved(false);setAttempt(null);setNotice('Unable to complete sign-in. Check your saved sign-in or try email sign-in.')}}
  finally{operation.current=false;if(active.current)setBusy(false)}
 }
 return <section className="live-card" aria-label="QR device sign-in"><h2>Sign in using another device</h2>{!enabled&&<p role="status">Device linking is unavailable. You can return to email sign-in.</p>}<p>Only use this if both devices are under your control. Never share a QR code with anyone.</p>
 <form onSubmit={e=>{e.preventDefault();void start()}}><label>Account email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} disabled={busy||attempt!==null} required autoComplete="email"/></label><button disabled={busy||!enabled}>{attempt?'Refresh QR code':'Create QR code'}</button></form>
 {qr&&attempt&&remaining>0&&<><img width="220" height="220" src={qr} alt="One-time device-link QR code"/><label>One-time device-link code<input readOnly value={attempt.challenge} autoComplete="off" spellCheck={false}/></label><p>Code expires in about {remaining} seconds.</p></>}
 {approved&&remaining>0&&<button type="button" disabled={busy||!enabled} onClick={()=>void redeem()}>Sign in</button>}
 <button type="button" disabled={busy} onClick={()=>void exit()}>Use email sign-in instead</button>{notice&&<p role="status">{notice}</p>}</section>
}
export function WebLinkedDevices({request,token,account}:{request:Request;token:string;account:string}){
 const [devices,setDevices]=useState<Device[]>([]),[challenge,setChallenge]=useState(''),[confirm,setConfirm]=useState(false),[revokeId,setRevokeId]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const scope=useRef({account,token}),active=useRef(true),operation=useRef(false);
 scope.current={account,token};
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 async function run(action:'list'|'approve'|'revoke-device'){
  if(operation.current)return;operation.current=true;setBusy(true);setNotice('');
  const current={account,token};const valid=()=>active.current&&scope.current.account===current.account&&scope.current.token===current.token;
  try{
   if(action==='approve'){
    const result=await request<{approved:boolean}>(root+'approve',{challenge:challenge.trim(),confirm:true},token,account);if(result.approved!==true)throw Error();
    if(valid()){setChallenge('');setConfirm(false);setNotice('Device approval recorded. The other browser must finish sign-in.')}
   }else if(action==='revoke-device'){
    const result=await request<{revoked:boolean}>(root+action,{id:revokeId,confirm:true},token,account);if(result.revoked!==true)throw Error();
    if(valid()){setRevokeId('');setNotice('Linked device or pending approval revoked.')}
   }
   if(!valid())return;
   const response=await request<{devices:unknown}>(root+'list',{},token,account);
   if(!validDevices(response.devices))throw Error();
   if(valid())setDevices(response.devices);
  }catch{if(valid()){setDevices([]);setNotice('Unable to complete the device-link request. Refresh and try again.')}}
  finally{operation.current=false;if(valid())setBusy(false)}
 }
 return <section className="live-card" aria-label="Linked devices"><h3>Device linking</h3><p>Use the one-time code shown on your own signed-out browser. Approval grants access to your account.</p>
 <form onSubmit={e=>{e.preventDefault();if(pattern.test(challenge.trim())&&confirm)void run('approve')}}><label>One-time device-link code<input value={challenge} onChange={e=>{setChallenge(e.target.value.slice(0,64));setConfirm(false)}} autoComplete="off" spellCheck={false} required maxLength={64} disabled={busy}/></label><label><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)} disabled={busy}/>I confirm this is my own device.</label><button disabled={busy||!confirm||!pattern.test(challenge.trim())}>Approve device</button></form>
 <button type="button" disabled={busy} onClick={()=>void run('list')}>Refresh linked devices</button>
 <ul>{devices.map(device=><li key={device.id}>{device.state==='linked'?'Linked browser':'Pending approved browser'} · expires {new Date(device.expiresAt).toLocaleString()} {revokeId===device.id?<><button type="button" disabled={busy} onClick={()=>void run('revoke-device')}>Confirm revoke</button><button type="button" disabled={busy} onClick={()=>setRevokeId('')}>Cancel</button></>:<button type="button" disabled={busy} onClick={()=>setRevokeId(device.id)}>Revoke</button>}</li>)}</ul>{notice&&<p role="status">{notice}</p>}</section>
}
