// Production entry: the fictional SQLite demo is not imported or mounted.
import './style.css';
import {createRoot} from 'react-dom/client';
import {LiveApp} from './LiveApp';
createRoot(document.getElementById('root')!).render(<LiveApp/>);
if(import.meta.env.PROD&&'serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register(import.meta.env.BASE_URL+'sw.js').catch(console.warn));
