import {useState} from 'react';
import type {JoinedRoomMetadata} from './joinedRoomMetadata';
export function OfflineJoinedRooms({rooms,search}:{rooms:JoinedRoomMetadata[];search:string}){
 const [selected,setSelected]=useState('');
 const query=search.trim().toLowerCase();
 const current=rooms.find(room=>room.id===selected);
 const matches=rooms.filter(room=>!query||[room.name,room.institutionName,room.kind].some(text=>text.toLowerCase().includes(query)));
 return <section className="live-card" aria-label="Saved joined groups">
  <h2>Saved joined groups</h2><p role="status">Offline metadata only. Reconnect to open chats or manage groups.</p>
  {!rooms.length?<p>Saved group access is unavailable or expired.</p>:<>
   {current&&<div aria-label="Saved group details"><h3>{current.name}</h3><p>{current.institutionName} · {current.kind}</p><button type="button" onClick={()=>setSelected('')}>Back to saved groups</button></div>}
   {!current&&matches.map(room=><button key={room.id} className="live-directory-row" type="button" onClick={()=>setSelected(room.id)}><strong>{room.name}</strong><small>{room.institutionName}</small></button>)}
   {!current&&!matches.length&&<p>No matching saved groups.</p>}
  </>}
 </section>
}
