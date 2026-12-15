// Production entry: the fictional SQLite demo is not imported or mounted.
import './style.css';
import {createRoot} from 'react-dom/client';
import {LiveApp} from './LiveApp';
createRoot(document.getElementById('root')!).render(<LiveApp/>);
if(import.meta.env.PROD&&'serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register(import.meta.env.BASE_URL+'sw.js').catch(console.warn));

// Installed mobile web apps can request the native orientation when supported.
// Normal browser tabs and desktop windows remain responsive; never force fullscreen.
function requestSchooldayOrientation(){
 const installed=window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & {standalone?:boolean}).standalone===true;
 if(!installed||navigator.maxTouchPoints<1||!window.matchMedia('(any-pointer: coarse)').matches)return;
 const orientation=screen.orientation as (ScreenOrientation & {lock?:(mode:'portrait-primary'|'landscape')=>Promise<void>})|undefined;
 if(!orientation?.lock)return;
 const tablet=Math.min(screen.width,screen.height)>=600;
 try{void orientation.lock(tablet?'landscape':'portrait-primary').catch(()=>{})}catch{/* Browser/OS controls rotation. */}
}
window.addEventListener('pageshow',requestSchooldayOrientation);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)requestSchooldayOrientation()});
requestSchooldayOrientation();
