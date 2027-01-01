import {useEffect,useState} from 'react';
import {readMenuCounts,type MenuCounts} from './menuNotificationCounts';
type Session={token:string;expiresAt:number;user:{id:string}};
type Request=<T>(path:string,body?:object,token?:string,expectedAccount?:string)=>Promise<T>;
export function useMenuNotificationCounts(session:Session|null,category:string|null,request:Request){
 const [snapshot,setSnapshot]=useState<{session:Session;counts:MenuCounts}|null>(null);
 useEffect(()=>{
  setSnapshot(null);
  if(!session||category!=='Connect')return;
  let active=true,timer:number|undefined,generation=0,running=false;
  const foreground=()=>document.visibilityState==='visible'&&navigator.onLine&&session.expiresAt>Date.now();
  const clear=()=>{generation++;setSnapshot(null);if(timer!==undefined)window.clearTimeout(timer);timer=undefined;};
  const load=async()=>{
   if(!active||running)return;
   if(!foreground()){setSnapshot(null);return;}
   running=true;const attempt=++generation;
   try{
    const data=await request<unknown>('/v1/auth/notifications/menu-counts',undefined,session.token,session.user.id);
    if(active&&attempt===generation&&foreground())setSnapshot({session,counts:readMenuCounts(data,session.user.id)});
   }catch{if(active&&attempt===generation)setSnapshot(null)}
   finally{running=false;if(active&&foreground())timer=window.setTimeout(load,attempt===generation?30000:0)}
  };
  const wake=()=>{clear();if(foreground())void load()};
  window.addEventListener('online',wake);window.addEventListener('offline',wake);document.addEventListener('visibilitychange',wake);
  void load();
  return()=>{active=false;generation++;if(timer!==undefined)window.clearTimeout(timer);window.removeEventListener('online',wake);window.removeEventListener('offline',wake);document.removeEventListener('visibilitychange',wake)};
 },[session,category,request]);
 return category==='Connect'&&snapshot?.session===session&&session&&session.expiresAt>Date.now()&&document.visibilityState==='visible'&&navigator.onLine?snapshot.counts:{};
}
