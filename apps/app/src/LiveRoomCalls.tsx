import {useEffect,useRef,useState} from 'react';
import {gatherIce} from './callProtocol';
import {browserCalling,captureFailure} from './browserCalling';
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
type Contact={id:string;name:string};
type Call={id:string;contactId:string;outgoing:boolean;video:boolean;status:string;expiresAt:number;name:string;owned:boolean;description:string|null};
type State={contacts:Contact[];calls:Call[]};
export function LiveRoomCalls({roomId,token,request,video,onClose}:{roomId:string;token:string;request:Request;video:boolean;onClose:()=>void}){
 const path='/v1/rooms/'+encodeURIComponent(roomId)+'/calls';
 const unsupported=browserCalling().unavailable;
 const [state,setState]=useState<State>({contacts:[],calls:[]}),[contact,setContact]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState('Checking calling availability…'),[ready,setReady]=useState(false),[connected,setConnected]=useState(false),[mute,setMute]=useState(false),[cameraOff,setCameraOff]=useState(false),[relayOnly,setRelayOnly]=useState(false),[activeId,setActiveId]=useState<string|null>(null);
 const pc=useRef<RTCPeerConnection|null>(null),stream=useRef<MediaStream|null>(null),localVideo=useRef<HTMLVideoElement>(null),remoteVideo=useRef<HTMLVideoElement>(null),active=useRef<string|null>(null),signalled=useRef<string|null>(null),lock=useRef(false),alive=useRef(true);
 const release=()=>{const peer=pc.current;pc.current=null;peer?.close();stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;if(localVideo.current)localVideo.current.srcObject=null;if(remoteVideo.current)remoteVideo.current.srcObject=null;active.current=null;signalled.current=null;if(alive.current){setActiveId(null);setConnected(false);setMute(false);setCameraOff(false)}};
 const post=(body:object)=>request<{ok:boolean}>(path,body,token);
 async function refresh(){const next=await request<State>(path,undefined,token);if(!alive.current||lock.current)return;setState(next);setReady(true);const id=active.current;if(!id)return;const row=next.calls.find(c=>c.id===id&&c.owned);if(!row){release();setStatus('Call ended or access expired.');return}const peer=pc.current;if(row.outgoing&&row.description&&peer&&!peer.remoteDescription){await peer.setRemoteDescription({type:'answer',sdp:row.description})}}
 useEffect(()=>{alive.current=true;let running=false;async function tick(){if(running||lock.current)return;running=true;try{await refresh();if(!active.current&&alive.current)setStatus(previous=>previous.startsWith('Call ended on this device.')?previous:'Select an accepted contact or answer an incoming call.')}catch(e){if(alive.current){setReady(false);release();setStatus(e instanceof Error?e.message:'Calling unavailable.')}}finally{running=false}}void tick();const timer=window.setInterval(tick,3500);return()=>{alive.current=false;clearInterval(timer);const id=signalled.current;release();if(id)void post({action:'end',id}).catch(()=>{})}},[path,token,request]);
 async function peerFor(wantsVideo:boolean){
  const unavailable=browserCalling().unavailable;
  if(unavailable)throw Error(unavailable);
  const cfg=await request<{iceServers:RTCIceServer[]}>(path,{action:'ice'},token);
  if(!alive.current)throw Error('Call closed.');
  const peer=new RTCPeerConnection({iceServers:cfg.iceServers,iceTransportPolicy:relayOnly?'relay':'all'});pc.current=peer;
  peer.onconnectionstatechange=()=>{if(!alive.current||pc.current!==peer)return;setConnected(peer.connectionState==='connected');setStatus(peer.connectionState==='connected'?'Connected':peer.connectionState==='failed'?'Media connection failed. End and retry.':peer.connectionState)};
  const remote=new MediaStream();if(remoteVideo.current)remoteVideo.current.srcObject=remote;
  peer.ontrack=e=>{if(pc.current===peer&&!remote.getTracks().some(t=>t.id===e.track.id))remote.addTrack(e.track)};
  let media:MediaStream;
  try{media=await navigator.mediaDevices.getUserMedia({audio:true,video:wantsVideo})}catch(e){throw captureFailure(e,wantsVideo)}
  if(!alive.current||pc.current!==peer){media.getTracks().forEach(t=>t.stop());throw Error('Call cancelled.')}
  stream.current=media;if(localVideo.current)localVideo.current.srcObject=media;media.getTracks().forEach(t=>peer.addTrack(t,media));return peer;
 }
 async function act(kind:'start'|'accept'|'end',call?:Call){
  if(lock.current||!ready)return;
  // Unsupported browsers may still decline. Do not accept remotely, fetch
  // ICE, or create a phantom call just to discover a missing browser API.
  const unavailable=browserCalling().unavailable;
  if(kind!=='end'&&unavailable){setStatus(unavailable);return}
  lock.current=true;setBusy(true);
  let id=call?.id??active.current;
  try{
   if(kind==='end'){
    const wasActive=active.current!==null;
    // End is a local privacy control first. Never hold capture open while
    // waiting for the network to notify the other participant.
    release();
    if(wasActive)setStatus('Call ended on this device. Confirming with the server…');
    try{if(id)await post({action:'end',id})}
    catch(e){
     if(!wasActive)throw e;
     if(alive.current)setStatus('Call ended on this device. The server did not confirm the end.');
     return;
    }
    if(alive.current)setStatus(wasActive?'Call ended on this device.':'Call ended.');
    return;
   }
   if(active.current)throw Error('End the active call first.');
   id=call?.id??crypto.randomUUID();active.current=id;setActiveId(id);
   if(kind==='start'){
    const peer=await peerFor(video);await peer.setLocalDescription(await peer.createOffer());await gatherIce(peer,25000);
    if(!alive.current||active.current!==id)throw Error('Call cancelled.');
    signalled.current=id;
    await post({action:'start',id,contactId:contact,video,offer:peer.localDescription?.sdp});setStatus('Calling…');
   }else{
    if(!call)throw Error('Call offer unavailable.');
    // Capture with the media type from the authenticated incoming call before
    // accepting remotely. A browser permission denial leaves it untouched.
    const peer=await peerFor(call.video);
    if(!alive.current||active.current!==id)throw Error('Call cancelled.');
    signalled.current=id;
    await post({action:'accept',id});
    const next=await request<State>(path,undefined,token);const accepted=next.calls.find(c=>c.id===id&&c.owned&&c.description);
    if(!accepted?.description||accepted.video!==call.video)throw Error('Call offer unavailable.');
    if(!alive.current||active.current!==id)throw Error('Call cancelled.');
    await peer.setRemoteDescription({type:'offer',sdp:accepted.description});await peer.setLocalDescription(await peer.createAnswer());await gatherIce(peer,25000);
    if(!alive.current)throw Error('Call cancelled.');
    await post({action:'answer',id,answer:peer.localDescription?.sdp});setStatus('Connecting…');
   }
  }catch(e){if(id&&kind!=='end'&&signalled.current===id)void post({action:'end',id}).catch(()=>{});release();if(alive.current)setStatus(e instanceof Error?e.message:'Call failed.')}finally{lock.current=false;if(alive.current){setBusy(false);void refresh().catch(()=>{})}}
 }
 function toggle(kind:'audio'|'video'){const tracks=kind==='audio'?stream.current?.getAudioTracks():stream.current?.getVideoTracks();if(!tracks?.length)return;const enabled=!tracks[0].enabled;tracks.forEach(t=>t.enabled=enabled);if(kind==='audio')setMute(!enabled);else setCameraOff(!enabled)}
 return <div role="dialog" aria-modal="true" aria-label="Schoolday calling" style={{position:'fixed',inset:0,zIndex:1000,background:'rgba(0,0,0,.65)',display:'grid',placeItems:'center',padding:16}}><section className="live-card" style={{width:'min(100%,500px)',maxHeight:'90vh',overflow:'auto',background:'white',color:'black',padding:16}}><button type="button" onClick={onClose}>Close</button><h2>{video?'Video':'Voice'} calls · pilot</h2><p role="status">{status}</p><p>Both users must open Calls in this group. Only mutually accepted pilot contacts can call.</p>{unsupported&&<p>{unsupported}</p>}
 {ready&&!activeId&&<><label>Contact<select value={contact} onChange={e=>setContact(e.target.value)}><option value="">Choose contact</option>{state.contacts.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label><input type="checkbox" checked={relayOnly} onChange={e=>setRelayOnly(e.target.checked)}/> Force TURN relay (connectivity test)</label><button disabled={!!unsupported||busy||!contact} onClick={()=>void act('start')}>Start {video?'video':'voice'} call</button>{state.calls.filter(c=>!c.outgoing&&c.status==='ringing').map(c=><article key={c.id}><strong>{c.name} · {c.video?'Video':'Voice'} call</strong><button disabled={!!unsupported||busy} onClick={()=>void act('accept',c)}>Accept</button><button disabled={busy} onClick={()=>void act('end',c)}>Decline</button></article>)}</>}
 <div style={{display:activeId?'grid':'none',gap:8}}><video ref={remoteVideo} autoPlay playsInline controls style={{width:'100%',maxHeight:280,background:'#111'}}/><video ref={localVideo} autoPlay playsInline muted style={{width:'35%',background:'#111'}}/><button disabled={!connected} onClick={()=>toggle('audio')}>{mute?'Unmute':'Mute'}</button><button disabled={!connected} onClick={()=>toggle('video')}>{cameraOff?'Camera on':'Camera off'}</button><button disabled={busy} onClick={()=>void act('end')}>End call</button></div></section></div>;
}
