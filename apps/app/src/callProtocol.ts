// Validate signalling before it reaches the browser's WebRTC implementation.
export type Signal = {type:'offer'|'answer';sdp:string};
export const MAX_SIGNAL=65536;
export function parseSignal(raw:string):Signal {
  if(raw.length>MAX_SIGNAL) throw new Error('Signalling message too large.');
  const value=JSON.parse(raw);
  if(!value||!['offer','answer'].includes(value.type)||typeof value.sdp!=='string'||!value.sdp.startsWith('v=0')||value.sdp.length>MAX_SIGNAL-256) throw new Error('Invalid call description.');
  return {type:value.type,sdp:value.sdp};
}
export function newRoom():string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
}
export function relayAddress(raw:string):string {
  const url=new URL(raw);
  if(url.username||url.password||url.search||url.hash) throw new Error('Use a signalling endpoint without credentials, query or fragment.');
  if(url.protocol!=='wss:'&&!(url.protocol==='ws:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname))) throw new Error('Use WSS (WS is allowed only on loopback for development).');
  return url.href;
}
// Wait for complete ICE gathering so manual exchange needs only two descriptions.
export function gatherIce(pc:RTCPeerConnection, timeout=15000):Promise<void> {
  if(pc.iceGatheringState==='complete') return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const cleanup=()=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',changed);pc.removeEventListener('connectionstatechange',changed)};
    const changed=()=>{if(pc.iceGatheringState==='complete'){cleanup();resolve()}else if(pc.connectionState==='closed'){cleanup();reject(new Error('Call closed.'))}};
    const timer=setTimeout(()=>{cleanup();reject(new Error('ICE gathering timed out; retry the call.'))},timeout);
    pc.addEventListener('icegatheringstatechange',changed);
    pc.addEventListener('connectionstatechange',changed);
    changed();
  });
}
