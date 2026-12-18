import {useEffect,useId,useRef,useState} from 'react';
import {GroupAvatar} from './GroupAvatar';
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
type Inbox={items:{id:string;kind:string;created:number;read:boolean;title?:string;logoKey?:string}[];unread:number;devices:number;institutionBranding?:boolean;showInstitution?:boolean;providers:{web:boolean;android:boolean;ios:boolean;vapidPublicKey:string}};
const root='/v1/auth/notifications';
const available=()=>typeof Notification!=='undefined'&&'serviceWorker' in navigator&&'PushManager' in window;
type BrowserPermission=NotificationPermission|'unsupported';
const browserPermission=():BrowserPermission=>
 typeof Notification!=='undefined'&&window.isSecureContext&&typeof Notification.requestPermission==='function'
  ?Notification.permission:'unsupported';

function keyBytes(value:string){const s=atob(value.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(value.length/4)*4,'='));return Uint8Array.from(s,c=>c.charCodeAt(0))}
export function LiveNotifications({token,account,request}:{token:string;account:string;request:Request}){
 const [data,setData]=useState<Inbox|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [permission,setPermission]=useState(browserPermission),[requestingPermission,setRequestingPermission]=useState(false);
 const permissionInFlight=useRef(false),permissionHelp=useId();
 useEffect(()=>{
  const update=()=>setPermission(browserPermission());
  window.addEventListener('focus',update);
  document.addEventListener('visibilitychange',update);
  return()=>{window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update)};
 },[]);
 async function allowBrowserNotifications(){
  // An explicit browser prompt is only for the undecided state and never
  // depends on service registration, provider readiness or login.
  if(permissionInFlight.current||busy)return;
  const current=browserPermission();
  setPermission(current);
  if(current!=='default')return;
  permissionInFlight.current=true;setRequestingPermission(true);setError('');setNotice('');
  try{
   const value=await Notification.requestPermission();
   setPermission(value);
   setNotice(value==='granted'?'Browser permission allowed. Register push when the service is ready.':'Manage notification access in browser site settings.');
  }catch{setPermission(browserPermission());setError('Browser notification permission unavailable.')}
  finally{permissionInFlight.current=false;setRequestingPermission(false)}
 }
 function requireBrowserConsent(){
  const current=browserPermission();
  setPermission(current);
  if(current!=='granted')throw Error('Notification permission not granted. Check browser settings.');
 }

 async function refresh(){setData(await request<Inbox>(root,undefined,token))}
 useEffect(()=>{let active=true;const run=()=>{if(document.visibilityState==='visible')request<Inbox>(root,undefined,token).then(v=>{if(active){setData(v);setError('')}}).catch(()=>{if(active)setError('Notifications unavailable. Check service readiness.')})};run();const timer=window.setInterval(run,20000);document.addEventListener('visibilitychange',run);return()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',run)}},[token]);
 async function action(fn:()=>Promise<void>){if(busy)return;setBusy(true);setError('');setNotice('');try{await fn();await refresh()}catch(e){setError(e instanceof Error?e.message:'Notification action failed')}finally{setBusy(false)}}
 return <section className="live-card" aria-label="Notifications"><h3>Notifications {data?.unread? '('+data.unread+' unread)':''}</h3><p>Group alerts show the institution name by default on new registrations. Message text and sender names stay private.</p><h4>Device permissions</h4><p role="status">Notifications: {permission}.</p><p>Camera access is requested only when scanning a private pairing QR on supported browsers. Bluetooth, media messaging and calls are not available yet.</p>
 <button type="button" aria-describedby={permissionHelp} disabled={busy||requestingPermission||permission!=='default'} onClick={()=>void allowBrowserNotifications()}>Allow notifications</button>
 <p id={permissionHelp}><small>Manage blocked permissions in the browser site settings. On iPhone, install the web app to the Home Screen for supported push notifications.</small></p>{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {data&&<><p>Browser push: {!available()?'Not supported on this browser':!data.providers.web?'Server not configured':data.devices?'Registered for this session':'Not registered'}</p><button aria-describedby={permissionHelp} disabled={busy||requestingPermission||permission!=='granted'||!available()||!data.providers.web} onClick={()=>void action(async()=>{
  requireBrowserConsent();
  const reg=await navigator.serviceWorker.getRegistration();
  if(!reg?.active)throw Error('Open the installed or fully loaded Schoolday web app.');
  requireBrowserConsent();
  const sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(data.providers.vapidPublicKey)});
  // A revocation while registration was awaiting the browser cannot lead to
  // publication of a new subscription to our service.
  requireBrowserConsent();
  await request(root+'/register',{platform:'web',subscription:sub.toJSON(),institutionNamesDefault:true},token);
  try{localStorage.removeItem('schoolday-push-disabled:'+account)}catch{};
  window.dispatchEvent(new Event('schoolday-push-preference'));setNotice('Device registered. Send a test notification to verify delivery.');
 })}>Register / refresh push</button>{data.institutionBranding&&data.devices>0&&<details open={data.showInstitution!==true}><summary>Notification privacy</summary><small>Institution names may reveal membership on your lock screen. Existing privacy preferences are retained.</small><button type="button" disabled={busy} onClick={()=>void action(async()=>{await request(root+'/branding',{showInstitution:data.showInstitution!==true},token)})}>{data.showInstitution?'Use generic alerts':'Use institution names'}</button></details>}<button disabled={busy} onClick={()=>void action(async()=>{await request(root+'/disable',{},token);try{localStorage.setItem('schoolday-push-disabled:'+account,'yes')}catch{};window.dispatchEvent(new Event('schoolday-push-preference'));if(available()){const reg=await navigator.serviceWorker.getRegistration();const sub=await reg?.pushManager.getSubscription();await sub?.unsubscribe()}setNotice('Push disabled for this session.')})}>Disable push</button><button disabled={busy||!data.devices} onClick={()=>void action(async()=>{await request(root+'/test',{},token);setNotice('Test queued. Check your device notifications.')})}>Send test notification</button><button disabled={busy||!data.unread} onClick={()=>void action(async()=>{await request(root+'/read',{},token)})}>Mark all read</button><button disabled={busy} onClick={()=>void action(refresh)}>Refresh</button>
 {data.items.length?data.items.map(n=><div key={n.id} style={{display:'flex',alignItems:'center',gap:12,padding:'10px 0'}}><GroupAvatar channel={n.logoKey??'schoolday'} title={n.title??'Schoolday'} size={40}/><div><strong>{n.kind==='group'?(n.title&&n.title!=='Schoolday'?n.title:'New group message'):n.kind==='private'?'New private message':'Test notification'}</strong><br/><small>{n.read?'Read':'Unread'} · {new Date(n.created).toLocaleString()}</small></div></div>):<p>No notifications yet.</p>}</>}</section>
}
// Browser permission requests require a direct user gesture.
export function PushPermissionOnboarding({token,account,request}:{token:string;account:string;request:Request}){
 const key='schoolday-push-disabled:'+account;
 const [dismissed,setDismissed]=useState(()=>{try{return localStorage.getItem(key)==='yes'}catch{return false}});
 const [permission,setPermission]=useState(()=>typeof Notification==='undefined'?'unsupported':Notification.permission);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 async function register(){
  const disabled=()=>{try{return localStorage.getItem(key)==='yes'}catch{return dismissed}};
  if(disabled())return;
  const inbox=await request<Inbox>(root,undefined,token);
  if(disabled())return;
  if(!inbox.providers.web)throw Error('Web push is not configured.');
  const reg=await navigator.serviceWorker.getRegistration();
  if(!reg?.active)throw Error('Notification service is still loading.');
  const sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(inbox.providers.vapidPublicKey)});
  if(disabled())return;
  await request(root+'/register',{platform:'web',subscription:sub.toJSON(),institutionNamesDefault:true},token);
  if(disabled())await request(root+'/disable',{},token);
 }
 useEffect(()=>{
  let active=true;
  const refresh=()=>{if(!active||!available()||dismissed)return;setPermission(Notification.permission);if(Notification.permission==='granted'&&document.visibilityState==='visible')void register().catch(()=>{})};
  const preference=()=>{try{setDismissed(localStorage.getItem(key)==='yes')}catch{}};window.addEventListener('schoolday-push-preference',preference);
  refresh();window.addEventListener('online',refresh);document.addEventListener('visibilitychange',refresh);
  const timer=window.setInterval(refresh,60000);
  return()=>{active=false;window.removeEventListener('schoolday-push-preference',preference);window.removeEventListener('online',refresh);document.removeEventListener('visibilitychange',refresh);clearInterval(timer)};
 },[token,dismissed]);
 if(!available()||dismissed||permission==='granted')return null;
 return <section className="live-card" aria-label="Notification setup"><strong>Enable notifications</strong><p>Get new group and private chat alerts. Group titles may include institution names. You can hide them in Notification privacy or continue without notifications.</p>{notice&&<p role="status">{notice}</p>}{permission==='denied'?<p>Allow notifications in browser site settings.</p>:<button disabled={busy} onClick={()=>{setBusy(true);void Notification.requestPermission().then(async p=>{setPermission(p);if(p==='granted')await register()}).catch(()=>setNotice('Registration unavailable. It will retry when connected.')).finally(()=>setBusy(false))}}>Enable notifications</button>}<button onClick={()=>{setDismissed(true);try{localStorage.setItem(key,'yes')}catch{}}}>Not now</button></section>
}
export function NotificationBell({token,request,onClick}:{token:string;request:Request;onClick:()=>void}){
 const [count,setCount]=useState(0);
 useEffect(()=>{let active=true;const run=()=>{if(document.visibilityState==='visible')request<Inbox>(root,undefined,token).then(v=>{if(active)setCount(v.unread)}).catch(()=>{})};run();const timer=window.setInterval(run,30000);document.addEventListener('visibilitychange',run);return()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',run)}},[token]);
 return <button type="button" className="live-notification-bell" onClick={onClick} aria-label={'Notifications'+(count?' ('+count+' unread)':'')}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M18 8a6 6 0 0 0-12 0c0 8-3 8-3 10h18c0-2-3-2-3-10M10 21h4"/></svg>{count>0&&<small>{count>99?'99+':count}</small>}</button>
}
