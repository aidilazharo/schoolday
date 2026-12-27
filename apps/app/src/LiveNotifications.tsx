import {useEffect,useLayoutEffect,useId,useRef,useState} from 'react';
import {GroupAvatar} from './GroupAvatar';
import {observeBrowserNotificationPermission,observeBrowserPermission} from './browser-notification-permission';
type Request=<T>(path:string,body?:object,token?:string,expectedAccount?:string)=>Promise<T>;
type Inbox={items:{id:string;kind:string;created:number;read:boolean;title?:string;logoKey?:string}[];unread:number;devices:number;institutionBranding?:boolean;showInstitution?:boolean;providers:{web:boolean;android:boolean;ios:boolean;vapidPublicKey:string}};
const root='/v1/auth/notifications';
// Some browsers deny persistent storage. Consent withdrawal must still win
// within the current page even if the preference cannot be persisted.
const pushPreferenceFallback=new Map<string,boolean>();
const pushPreferenceKey=(account:string)=>'schoolday-push-disabled:'+account;
function pushDisabled(account:string){
 const fallback=pushPreferenceFallback.get(account);
 if(fallback!==undefined)return fallback;
 try{return localStorage.getItem(pushPreferenceKey(account))==='yes'}catch{return false}
}
function setPushDisabled(account:string,disabled:boolean){
 try{
  if(disabled)localStorage.setItem(pushPreferenceKey(account),'yes');
  else localStorage.removeItem(pushPreferenceKey(account));
  pushPreferenceFallback.delete(account);
 }catch{pushPreferenceFallback.set(account,disabled)}
 window.dispatchEvent(new Event('schoolday-push-preference'));
}

const available=()=>typeof window!=='undefined'&&typeof navigator!=='undefined'&&window.isSecureContext&&typeof Notification!=='undefined'&&'serviceWorker' in navigator&&'PushManager' in window;
type BrowserPermission=NotificationPermission|'unsupported';
const browserPermission=():BrowserPermission=>
 typeof window!=='undefined'&&window.isSecureContext&&typeof Notification!=='undefined'&&typeof Notification.requestPermission==='function'
  ?Notification.permission:'unsupported';
const permissionLabel:Record<BrowserPermission,string>={
 default:'Not decided',denied:'Blocked in browser settings',granted:'Allowed',unsupported:'Unavailable in this browser or context',
};

type MediaPermissionStatus=PermissionState|'unreported'|'unsupported';
const mediaPermissionLabel:Record<MediaPermissionStatus,string>={
 prompt:'Not decided',denied:'Blocked in browser settings',granted:'Allowed',
 unreported:'Status not reported by this browser',unsupported:'Unavailable in this browser or context',
};

function MediaPermission({name,label}:{name:'camera'|'microphone';label:string}){
 const [status,setStatus]=useState<MediaPermissionStatus>('unreported');
 useEffect(()=>{
  let stop:(()=>void)|undefined;
  const refresh=()=>{
   stop?.();
   if(!window.isSecureContext||typeof navigator.mediaDevices?.getUserMedia!=='function'){
    setStatus('unsupported');return;
   }
   stop=observeBrowserPermission(navigator.permissions,name,setStatus,()=>setStatus('unreported'));
  };
  const visible=()=>{if(document.visibilityState==='visible')refresh()};
  refresh();
  window.addEventListener('focus',refresh);
  document.addEventListener('visibilitychange',visible);
  return()=>{
   stop?.();
   window.removeEventListener('focus',refresh);
   document.removeEventListener('visibilitychange',visible);
  };
 },[name]);
 return <p role="status">{label}: {mediaPermissionLabel[status]}.</p>;
}

function keyBytes(value:string){const s=atob(value.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(value.length/4)*4,'='));return Uint8Array.from(s,c=>c.charCodeAt(0))}
// Browser permission and subscription operations cannot be cancelled. A
// cleanup invalidates their results before the next UI can use this account.
function useNotificationLifetime(account:string,token:string){
 const generation=useRef(0);
 useLayoutEffect(()=>()=>{generation.current++},[account,token]);
 return generation;
}
export function LiveNotifications({token,account,request}:{token:string;account:string;request:Request}){
 const [data,setData]=useState<Inbox|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [permission,setPermission]=useState(browserPermission),[requestingPermission,setRequestingPermission]=useState(false);
 const permissionInFlight=useRef(false),permissionHelp=useId();
 const lifetime=useNotificationLifetime(account,token);
 useEffect(()=>{
  const update=()=>setPermission(browserPermission());
  window.addEventListener('focus',update);
  document.addEventListener('visibilitychange',update);
  const stopPermissionObserver=observeBrowserNotificationPermission(navigator.permissions,update);
  return()=>{stopPermissionObserver();window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update)};
 },[]);
 async function allowBrowserNotifications(){
  // An explicit browser prompt is only for the undecided state and never
  // depends on service registration, provider readiness or login.
  if(permissionInFlight.current||busy)return;
  const current=browserPermission();
  setPermission(current);
  if(current!=='default')return;
  const generation=lifetime.current;
  permissionInFlight.current=true;setRequestingPermission(true);setError('');setNotice('');
  try{
   const result=await Notification.requestPermission();
   if(lifetime.current!==generation)return;
   // The user can change site settings while the prompt result is pending.
   const latest=browserPermission();
   setPermission(latest);
   if(result==='granted'&&latest==='granted')setNotice('Browser permission allowed. Register push when the service is ready.');
  }catch{if(lifetime.current===generation){setPermission(browserPermission());setError('Browser notification permission unavailable.')}}
  finally{permissionInFlight.current=false;if(lifetime.current===generation)setRequestingPermission(false)}
 }
 function requireBrowserConsent(){
  const current=browserPermission();
  setPermission(current);
  if(current!=='granted')throw Error('Notification permission not granted. Check browser settings.');
 }

 async function refresh(){
  const generation=lifetime.current,next=await request<Inbox>(root,undefined,token,account);
  if(lifetime.current===generation)setData(next);
 }
 useEffect(()=>{let active=true;const run=()=>{if(document.visibilityState==='visible')request<Inbox>(root,undefined,token,account).then(v=>{if(active){setData(v);setError('')}}).catch(()=>{if(active)setError('Notifications unavailable. Check service readiness.')})};run();const timer=window.setInterval(run,20000);document.addEventListener('visibilitychange',run);return()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',run)}},[account,token]);
 async function action(fn:(current:()=>boolean)=>Promise<void>){
  if(busy)return;
  const generation=lifetime.current,current=()=>lifetime.current===generation;
  setBusy(true);setError('');setNotice('');
  try{await fn(current);if(current())await refresh()}
  catch(e){if(current())setError(e instanceof Error?e.message:'Notification action failed')}
  finally{if(current())setBusy(false)}
 }
 return <section className="live-card" aria-label="Notifications"><h3>Notifications {data?.unread? '('+data.unread+' unread)':''}</h3><p>Group alerts show the institution name by default on new registrations. Message text and sender names stay private.</p><h4>Device permissions</h4><p role="status">Notifications: {permissionLabel[permission]}.</p><MediaPermission name="camera" label="Camera"/><MediaPermission name="microphone" label="Microphone"/><p>Camera and microphone access is requested only for an explicitly selected supported QR or call feature. Photo, video and document attachments use a picker; the app does not request broad library access. Nearby device discovery and Bluetooth are not requested by this browser screen. Location and contact details can be entered manually.</p>
 <button type="button" aria-describedby={permissionHelp} disabled={busy||requestingPermission||permission!=='default'} onClick={()=>void allowBrowserNotifications()}>Allow notifications</button>
 <p id={permissionHelp}><small>Manage blocked permissions in the browser site settings. On iPhone, install the web app to the Home Screen for supported push notifications.</small></p>{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {data&&<><p>Browser push: {!available()?'Not supported on this browser':!data.providers.web?'Server not configured':data.devices?'Registered for this session':'Not registered'}</p><button aria-describedby={permissionHelp} disabled={busy||requestingPermission||permission!=='granted'||!available()||!data.providers.web} onClick={()=>void action(async current=>{
  requireBrowserConsent();
  const reg=await navigator.serviceWorker.getRegistration();
  if(!current())return;
  if(!reg?.active)throw Error('Open the installed or fully loaded Schoolday web app.');
  requireBrowserConsent();
  const existing=await reg.pushManager.getSubscription();
  if(!current())return;
  requireBrowserConsent();
  const sub=existing||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(data.providers.vapidPublicKey)});
  if(!current())return;
  // A revocation while registration was awaiting the browser cannot lead to
  // publication of a new subscription to our service.
  requireBrowserConsent();
  await request(root+'/register',{platform:'web',subscription:sub.toJSON(),institutionNamesDefault:true},token,account);
  if(!current())return;
  setPushDisabled(account,false);setNotice('Device registered. Send a test notification to verify delivery.');
 })}>Register / refresh push</button>{data.institutionBranding&&data.devices>0&&<details open={data.showInstitution!==true}><summary>Notification privacy</summary><small>Institution names may reveal membership on your lock screen. Existing privacy preferences are retained.</small><button type="button" disabled={busy} onClick={()=>void action(async()=>{await request(root+'/branding',{showInstitution:data.showInstitution!==true},token,account)})}>{data.showInstitution?'Use generic alerts':'Use institution names'}</button></details>}<button disabled={busy} onClick={()=>void action(async current=>{
  if(!current())return;
  // Opt out locally before the request so an automatic registration cannot race the disable.
  setPushDisabled(account,true);
  await request(root+'/disable',{},token,account);
  // The subscription belongs to the browser origin, not this account. Leave
  // it available for other accounts; server-side session delivery is disabled.
  if(current())setNotice('Push disabled for this session.');
 })}>Disable push</button><button disabled={busy||!data.devices} onClick={()=>void action(async current=>{await request(root+'/test',{},token,account);if(current())setNotice('Test queued. Check your device notifications.')})}>Send test notification</button><button disabled={busy||!data.unread} onClick={()=>void action(async()=>{await request(root+'/read',{},token,account)})}>Mark all read</button><button disabled={busy} onClick={()=>void action(refresh)}>Refresh</button>
 {data.items.length?data.items.map(n=><div key={n.id} style={{display:'flex',alignItems:'center',gap:12,padding:'10px 0'}}><GroupAvatar channel={n.logoKey??'schoolday'} title={n.title??'Schoolday'} size={40}/><div><strong>{n.kind==='group'?(n.title&&n.title!=='Schoolday'?n.title:'New group message'):n.kind==='private'?'New private message':'Test notification'}</strong><br/><small>{n.read?'Read':'Unread'} · {new Date(n.created).toLocaleString()}</small></div></div>):<p>No notifications yet.</p>}</>}</section>
}
// Browser permission requests require a direct user gesture.
export function PushPermissionOnboarding({token,account,request}:{token:string;account:string;request:Request}){
 const key=pushPreferenceKey(account);
 const [dismissed,setDismissed]=useState(()=>pushDisabled(account));
 const [permission,setPermission]=useState(browserPermission);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const promptInFlight=useRef(false),registrationInFlight=useRef(false),lifetime=useNotificationLifetime(account,token);
 async function register(generation:number){
  const disabled=()=>pushDisabled(account);
  const canRegister=()=>lifetime.current===generation&&available()&&!disabled()&&browserPermission()==='granted';
  if(!canRegister()||registrationInFlight.current)return;
  registrationInFlight.current=true;
  try{
  const inbox=await request<Inbox>(root,undefined,token,account);
  if(!canRegister())return;
  if(!inbox.providers.web)throw Error('Web push is not configured.');
  const reg=await navigator.serviceWorker.getRegistration();
  if(!reg?.active)throw Error('Notification service is still loading.');
  if(!canRegister())return;
  const existing=await reg.pushManager.getSubscription();
  if(!canRegister())return;
  const sub=existing||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(inbox.providers.vapidPublicKey)});
  if(!canRegister())return;
  await request(root+'/register',{platform:'web',subscription:sub.toJSON(),institutionNamesDefault:true},token,account);
  if(lifetime.current===generation&&disabled())await request(root+'/disable',{},token,account);
  }finally{registrationInFlight.current=false}
 }
 useEffect(()=>{
  let active=true;
  const generation=lifetime.current;
  const refresh=()=>{if(!active||dismissed||lifetime.current!==generation)return;const current=browserPermission();setPermission(current);if(current==='granted'&&document.visibilityState==='visible')void register(generation).catch(()=>{})};
  const preference=()=>setDismissed(pushDisabled(account));
  const crossTab=(event:StorageEvent)=>{if(event.key===key){pushPreferenceFallback.delete(account);preference()}};
  preference();
  window.addEventListener('schoolday-push-preference',preference);
  window.addEventListener('storage',crossTab);
  // A browser settings event updates the setup card only. Keep push
  // registration on its existing refresh and explicit consent paths.
  const updatePermission=()=>{if(active&&!dismissed)setPermission(browserPermission())};
  const stopPermissionObserver=dismissed?undefined:observeBrowserNotificationPermission(navigator.permissions,updatePermission);
  window.addEventListener('focus',updatePermission);
  refresh();window.addEventListener('online',refresh);document.addEventListener('visibilitychange',refresh);
  const timer=window.setInterval(refresh,60000);
  return()=>{
   active=false;stopPermissionObserver?.();
   window.removeEventListener('focus',updatePermission);
   window.removeEventListener('schoolday-push-preference',preference);
   window.removeEventListener('storage',crossTab);
   window.removeEventListener('online',refresh);
   document.removeEventListener('visibilitychange',refresh);
   clearInterval(timer);
  };
 },[account,token,dismissed]);
 async function requestPermission(){
  const current=browserPermission();setPermission(current);
  if(!available()||current!=='default'||promptInFlight.current)return;
  const generation=lifetime.current;
  promptInFlight.current=true;setBusy(true);
  try{
   const result=await Notification.requestPermission();
   if(lifetime.current!==generation)return;
   const latest=browserPermission();
   setPermission(latest);
   if(result==='granted'&&latest==='granted')await register(generation);
  }
  catch{if(lifetime.current===generation){setPermission(browserPermission());setNotice('Notifications unavailable. Check browser site settings and try again.')}}
  finally{promptInFlight.current=false;if(lifetime.current===generation)setBusy(false)}
 }
 if(!available()||dismissed||permission==='granted'||permission==='unsupported')return null;
 return <section className="live-card" aria-label="Notification setup"><strong>Enable notifications</strong><p>Get new group and private chat alerts. Group titles may include institution names. You can hide them in Notification privacy or continue without notifications.</p>{notice&&<p role="status">{notice}</p>}{permission==='denied'?<p>Allow notifications in browser site settings.</p>:<button disabled={busy} onClick={()=>void requestPermission()}>Enable notifications</button>}<button onClick={()=>{setDismissed(true);setPushDisabled(account,true)}}>Not now</button></section>
}
export function NotificationBell({token,account,request,onClick}:{token:string;account:string;request:Request;onClick:()=>void}){
 const [count,setCount]=useState(0);
 useEffect(()=>{let active=true;const run=()=>{if(document.visibilityState==='visible')request<Inbox>(root,undefined,token,account).then(v=>{if(active)setCount(v.unread)}).catch(()=>{})};run();const timer=window.setInterval(run,30000);document.addEventListener('visibilitychange',run);return()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',run)}},[account,token]);
 return <button type="button" className="live-notification-bell" onClick={onClick} aria-label={'Notifications'+(count?' ('+count+' unread)':'')}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M18 8a6 6 0 0 0-12 0c0 8-3 8-3 10h18c0-2-3-2-3-10M10 21h4"/></svg>{count>0&&<small>{count>99?'99+':count}</small>}</button>
}
