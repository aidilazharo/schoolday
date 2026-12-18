import {useEffect,useState} from 'react';

type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
type Notice={id:string;text:string;created:number};
const messageId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const roomIdPattern=/^[a-zA-Z0-9_-]{1,100}$/;

function parseNotice(value:unknown):Notice|null{
 if(!value||typeof value!=='object'||!('notice' in value))throw Error('Class notice unavailable');
 if(value.notice===null)return null;
 const notice=value.notice as Partial<Notice>|undefined;
 if(!notice||typeof notice.id!=='string'||!messageId.test(notice.id)||typeof notice.text!=='string'||notice.text.length>4000||
  !notice.text.trim()||new TextEncoder().encode(notice.text).length>4000||typeof notice.created!=='number'||
  !Number.isSafeInteger(notice.created)||notice.created<=0)throw Error('Class notice unavailable');
 return {id:notice.id,text:notice.text,created:notice.created};
}

// Only the selected authenticated room with a server hint mounts this view.
export function PinnedClassNotice({roomId,token,request,visible,suppressedIds}:{roomId:string;token:string;request:Request;visible:boolean;suppressedIds:string[]}){
 const [notice,setNotice]=useState<Notice|null>(null);
 useEffect(()=>{
  let active=true,timer:number|undefined;
  setNotice(null);
  if(!token||!roomIdPattern.test(roomId))return;
  const path='/v1/rooms/'+encodeURIComponent(roomId)+'/pinned-notice';
  async function refresh(){
   if(!active)return;
   if(document.visibilityState==='visible'){
    try{
     const next=parseNotice(await request<unknown>(path,undefined,token));
     if(active)setNotice(next);
    }catch{
     // Unconfigured, denied or unavailable requires no error or re-probe.
     if(active)setNotice(null);
     return;
    }
   }
   if(active)timer=window.setTimeout(refresh,60000);
  }
  void refresh();
  return()=>{active=false;window.clearTimeout(timer)};
 },[roomId,token,request]);
 if(!visible||!notice||suppressedIds.includes(notice.id))return null;
 return <section className="live-room-notice" aria-label="Pinned class notice">
  <strong>Pinned class notice</strong>
  <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{notice.text}</p>
 </section>;
}
