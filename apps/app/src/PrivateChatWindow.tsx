import {useMemo,useState} from 'react';
import {chatRenderWindow} from './chatRenderWindow';
import {createChatTextSearch} from './chatTextSearch';

export type ChatLine={id:string;own:boolean;text:string};
export function PrivateChatWindow({messages,initialCursor,loadEarlier}:{messages:ChatLine[];initialCursor:string|null|undefined;loadEarlier:(cursor:string)=>Promise<{messages:ChatLine[];nextBefore:string|null}>}){
 const [before,setBefore]=useState<string|null>(null);
 const [query,setQuery]=useState('');
 const [older,setOlder]=useState<ChatLine[]>([]);
 const [cursor,setCursor]=useState<string|null|undefined>(undefined);
 const [loading,setLoading]=useState(false);
 const [historyError,setHistoryError]=useState('');
 const activeCursor=cursor===undefined?initialCursor:cursor;
 const combined=useMemo(()=>Array.from(new Map([...older,...messages].map(row=>[row.id,row])).values()),[older,messages]);
 const search=useMemo(()=>createChatTextSearch(combined),[combined]);
 const searching=query.trim().length>0;
 const matches=search(query);
 const page=chatRenderWindow(matches,before);
 async function earlier(){
  if(!activeCursor||loading)return;
  setLoading(true);setHistoryError('');
  try{
   const next=await loadEarlier(activeCursor);
   if(next.nextBefore===activeCursor)throw Error('History page did not advance');
   setOlder(old=>Array.from(new Map([...next.messages,...old].map(row=>[row.id,row])).values()));
   setCursor(next.nextBefore);
   if(!searching&&next.messages.length&&combined.length)setBefore(combined[0].id);
  }catch{setHistoryError('Unable to load older messages. Try again.')}
  finally{setLoading(false)}
 }
 return <>
  <label>Search loaded messages <input type="search" value={query} maxLength={160} onChange={event=>{setQuery(event.target.value);setBefore(null)}} /></label>
  {searching&&<p role="status">{matches.length?matches.length+' matching loaded messages':'No matches in loaded messages'}</p>}
  {page.olderBeforeId?<button type="button" onClick={()=>setBefore(page.olderBeforeId)}>{searching?'Older matches':'Older messages'}</button>:activeCursor&&<button type="button" disabled={loading} onClick={()=>void earlier()}>{loading?'Loading older messages…':'Load older messages'}</button>}
  {historyError&&<p role="status">{historyError}</p>}
  {page.rows.map(m=><div key={m.id} className={"live-chat-bubble"+(m.own?" own":"")}><small>{m.own?'You':'Contact'}</small><p>{m.text}</p></div>)}
  {page.hasNewer&&<button type="button" onClick={()=>setBefore(page.newerBeforeId)}>{searching?'Newer matches':'Newer messages'}</button>}
 </>;
}
