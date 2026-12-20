import {useEffect,useRef,useState} from 'react';
import {gatherIce,newRoom,parseSignal,relayAddress,type Signal} from './callProtocol';
import {browserCalling,captureFailure,relayUnavailable} from './browserCalling';
import {LocalCallingDiagnostics} from './LocalCallingDiagnostics';
import './calls.css';

type Role='caller'|'callee';
type Mode='manual'|'relay';
// Adult-only fictional-account lab; do not enable on real student accounts.
export function Calls({adult}:{adult:boolean}) {
  const [mode,setMode]=useState<Mode>('manual');
  const [role,setRole]=useState<Role>('caller');
  const [video,setVideo]=useState(false);
  const [endpoint,setEndpoint]=useState(import.meta.env.VITE_CALL_SIGNAL_URL||'');
  const [room,setRoom]=useState('');
  const [ready,setReady]=useState(false);
  const [connectedRelay,setConnectedRelay]=useState(false);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('Idle');
  const [error,setError]=useState('');
  const [incoming,setIncoming]=useState('');
  const [outgoing,setOutgoing]=useState('');
  const [active,setActive]=useState(false);
  const [muted,setMuted]=useState(false);
  const [cameraOff,setCameraOff]=useState(false);
  const pc=useRef<RTCPeerConnection|null>(null);
  const socket=useRef<WebSocket|null>(null);
  const local=useRef<MediaStream|null>(null);
  const remote=useRef<MediaStream|null>(null);
  const localVideo=useRef<HTMLVideoElement>(null);
  const remoteVideo=useRef<HTMLVideoElement>(null);
  const generation=useRef(0);
  const pending=useRef(false);
  const diagnosticRun=useRef<AbortController|null>(null);
  const support=browserCalling();
  function release(){
    generation.current++;pending.current=false;
    const ws=socket.current;socket.current=null;if(ws){ws.onmessage=null;ws.onclose=null;ws.onerror=null;ws.close()}
    const peer=pc.current;pc.current=null;if(peer){peer.onconnectionstatechange=null;peer.ontrack=null;peer.close()}
    local.current?.getTracks().forEach(t=>t.stop());remote.current?.getTracks().forEach(t=>t.stop());local.current=null;remote.current=null;
    if(localVideo.current)localVideo.current.srcObject=null;
    if(remoteVideo.current)remoteVideo.current.srcObject=null;
  }
  useEffect(()=>()=>release(),[]);
  function end(message='Call ended'){release();setReady(false);setConnectedRelay(false);setBusy(false);setActive(false);setMuted(false);setCameraOff(false);setIncoming('');setOutgoing('');setRoom('');setStatus(message)}
  function fail(e:unknown){end('Call unavailable');setError(e instanceof Error?e.message:'Unable to establish call.')}
  function connect(){
    if(socket.current||!adult)return;
    diagnosticRun.current?.abort();
    setError('');
    try{
      const current=browserCalling();
      if(current.unavailable||!current.webSocket)throw Error(current.unavailable??relayUnavailable);
      if(!/^[a-f0-9]{64}$/.test(room))throw new Error('Enter the 64-character private room code.');
      const ws=new WebSocket(relayAddress(endpoint));socket.current=ws;setStatus('Connecting to relay');setConnectedRelay(true);
      ws.onopen=()=>ws.send(JSON.stringify({type:'join',room,role}));
      ws.onmessage=event=>{
        if(socket.current!==ws||typeof event.data!=='string')return;
        try {
          const message=JSON.parse(event.data);
          if(message.type==='ready'){setReady(true);setStatus('Both peers joined. Caller may start.')}
          else if(message.type==='offer'||message.type==='answer'){
            const signal=parseSignal(event.data);
            if(signal.type!==(role==='caller'?'answer':'offer'))throw new Error('Unexpected description.');
            setIncoming(JSON.stringify(signal));setStatus(signal.type==='offer'?'Incoming call — accept or end':'Answer received — apply to connect');
          }else if(message.type==='error'){fail(new Error('Relay rejected the session. Generate a new code.'))}
        }catch(e){fail(e)}
      };
      ws.onerror=()=>{if(socket.current===ws)fail(new Error('Signalling connection failed.'))};
      ws.onclose=()=>{if(socket.current===ws)end('Signalling session closed')};
    }catch(e){fail(e)}
  }
  async function ensurePeer(callVideo:boolean,epoch:number){
    if(pc.current)return pc.current;
    const unavailable=browserCalling().unavailable;
    if(unavailable)throw Error(unavailable);
    const stun=import.meta.env.VITE_CALL_STUN_URL;
    const peer=new RTCPeerConnection({iceServers:mode==='relay'&&stun?[{urls:stun}]:[]});
    pc.current=peer;
    peer.onconnectionstatechange=()=>{if(pc.current!==peer)return;setStatus(peer.connectionState==='connected'?'Connected · encrypted media':peer.connectionState);if(peer.connectionState==='failed')fail(new Error('No reachable media route. Retry on the same LAN or configure ICE infrastructure.'))};
    remote.current=new MediaStream();
    if(remoteVideo.current)remoteVideo.current.srcObject=remote.current;
    peer.ontrack=e=>{if(pc.current===peer&&remote.current&&!remote.current.getTracks().some(t=>t.id===e.track.id))remote.current.addTrack(e.track)};
    let stream:MediaStream;
    try{stream=await navigator.mediaDevices.getUserMedia({audio:true,video:callVideo})}catch(e){throw captureFailure(e,callVideo)}
    if(generation.current!==epoch||pc.current!==peer){stream.getTracks().forEach(t=>t.stop());throw new Error('Call cancelled.')}
    local.current=stream;
    if(localVideo.current)localVideo.current.srcObject=stream;
    stream.getTracks().forEach(t=>peer.addTrack(t,stream));
    setActive(true);
    return peer;
  }
  async function run(action:'offer'|'answer'|'apply'){
    if(!adult||pending.current||(mode==='relay'&&!ready))return;
    diagnosticRun.current?.abort();
    pending.current=true;setBusy(true);setError('');
    const epoch=generation.current;
    try{
      if(action==='offer'&&role!=='caller'||action==='answer'&&role!=='callee'||action==='apply'&&role!=='caller')throw new Error('Wrong call role.');
      const received=action==='offer'?null:parseSignal(incoming);
      if(received&&received.type!==(action==='answer'?'offer':'answer'))throw new Error('Wrong description type.');
      if(action==='apply'&&!pc.current)throw new Error('Create an offer first.');
      const peer=await ensurePeer(video,epoch);
      if(generation.current!==epoch)return;
      if(received)await peer.setRemoteDescription(received);
      if(action==='apply'){setIncoming('');setStatus('Connecting media');return}
      await peer.setLocalDescription(action==='offer'?await peer.createOffer():await peer.createAnswer());
      await gatherIce(peer);
      if(generation.current!==epoch)return;
      const description=peer.localDescription;
      if(!description)throw new Error('Missing local description.');
      const wire=JSON.stringify(parseSignal(JSON.stringify({type:description.type,sdp:description.sdp})));
      if(mode==='relay'){
        if(socket.current?.readyState!==WebSocket.OPEN)throw new Error('Signalling connection closed.');
        socket.current.send(wire);
      }else setOutgoing(wire);
      setIncoming('');setStatus(action==='offer'?'Waiting for answer':'Connecting media');
    }catch(e){if(generation.current===epoch)fail(e)}
    finally{if(generation.current===epoch){pending.current=false;setBusy(false)}}
  }
  function toggle(kind:'audio'|'video'){const tracks=kind==='audio'?local.current?.getAudioTracks():local.current?.getVideoTracks();if(!tracks?.length)return;const enabled=!tracks[0].enabled;tracks.forEach(t=>t.enabled=enabled);if(kind==='audio')setMuted(!enabled);else setCameraOff(!enabled)}
  if(!adult)return <section className="feature-card"><h2>Voice & video calls</h2><p>Not available for minor accounts until verified identity, guardian permissions and contact safeguards are implemented.</p></section>;
  const locked=active||connectedRelay||busy;
  return <section className="feature-card call-lab">
    <h2>Voice & video calls — development lab</h2>
    <p>Two consenting adult testers only. No verified Schoolday identity, ringing in background, or group calls. Share codes and descriptions privately with a known tester; never use real student data.</p>
    <label>Signalling<select value={mode} disabled={locked} onChange={e=>{end('Idle');setMode(e.target.value as Mode)}}><option value="manual">Offline / LAN — manual exchange</option><option value="relay" disabled={!support.webSocket}>WebSocket relay</option></select></label>
    <label>Device role<select value={role} disabled={locked} onChange={e=>{end('Idle');setRole(e.target.value as Role)}}><option value="caller">Caller</option><option value="callee">Receiver</option></select></label>
    <label>Media<select value={video?'video':'audio'} disabled={locked} onChange={e=>setVideo(e.target.value==='video')}><option value="audio">Audio only</option><option value="video">Audio and video</option></select></label>
    {support.unavailable&&<p>{support.unavailable}</p>}
    {!support.webSocket&&<p>{relayUnavailable}</p>}
    <LocalCallingDiagnostics blocked={locked} activeRun={diagnosticRun}/>
    {mode==='relay'?<>
      <label>WSS signalling endpoint<input value={endpoint} disabled={locked} onChange={e=>setEndpoint(e.target.value)} placeholder="wss://your-signalling-host/calls"/></label>
      <label>Private room code<input value={room} disabled={locked} autoComplete="off" spellCheck={false} onChange={e=>setRoom(e.target.value.trim())}/></label>
      <div className="call-actions">{role==='caller'&&<button disabled={locked} onClick={()=>{try{setRoom(newRoom())}catch(e){fail(e)}}}>Generate code</button>}<button disabled={locked||!room||!endpoint||!!support.unavailable||!support.webSocket} onClick={connect}>Join relay</button></div>
    </>:<p>Connect both devices to the same reachable Wi-Fi. Caller creates an offer, receiver pastes it and creates an answer, caller pastes the answer. Exchange these descriptions out of band. No automatic discovery or internet service is required once the app is loaded.</p>}
    {mode==='manual'&&<label>Received description<textarea rows={4} value={incoming} disabled={busy} onChange={e=>setIncoming(e.target.value)} maxLength={65536}/></label>}
    {mode==='manual'&&outgoing&&<label>Share this description privately<textarea rows={4} value={outgoing} readOnly onFocus={e=>e.target.select()}/></label>}
    <div className="call-actions">
      {role==='caller'&&<button disabled={!!support.unavailable||busy||active||(mode==='relay'&&!ready)} onClick={()=>void run('offer')}>Create offer / call</button>}
      {role==='callee'&&<button disabled={!!support.unavailable||busy||active||!incoming||(mode==='relay'&&!ready)} onClick={()=>void run('answer')}>Accept / create answer</button>}
      {role==='caller'&&<button disabled={busy||!active||!incoming||(mode==='relay'&&!ready)} onClick={()=>void run('apply')}>Apply answer</button>}
      <button disabled={!active&&!connectedRelay&&!busy} onClick={()=>end()}>End / decline</button>
      {active&&<button onClick={()=>toggle('audio')}>{muted?'Unmute':'Mute'}</button>}
      {active&&video&&<button onClick={()=>toggle('video')}>{cameraOff?'Camera on':'Camera off'}</button>}
    </div>
    <p role="status">{status}</p>{error&&<p role="alert">{error}</p>}
    <div className="call-media"><div><small>Remote media</small><video ref={remoteVideo} autoPlay playsInline controls/></div><div><small>Local preview</small><video ref={localVideo} autoPlay playsInline muted/></div></div>
  </section>;
}
