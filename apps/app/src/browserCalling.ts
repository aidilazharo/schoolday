// Passive API checks only. Never trigger permission prompts, construct a
// transport, enumerate devices, or infer hardware from browser/device names.
type BrowserSurface={
 isSecureContext?:boolean;
 RTCPeerConnection?:unknown;
 MediaStream?:unknown;
 WebSocket?:unknown;
 WebTransport?:unknown;
 VideoEncoder?:unknown;
 VideoDecoder?:unknown;
 navigator?:{mediaDevices?:{getUserMedia?:unknown};mediaCapabilities?:{decodingInfo?:unknown}};
};
export const browserCallUnavailable='Calling is not supported in this browser. You can still use chat.';
export const secureCallUnavailable='Calling requires a secure connection (HTTPS or localhost). You can still use chat.';
export const relayUnavailable='WebSocket relay is unavailable in this browser. Use manual signalling instead.';
export function browserCalling(surface:BrowserSurface=globalThis){
 const secure=surface.isSecureContext===true;
 const media=typeof surface.navigator?.mediaDevices?.getUserMedia==='function';
 const webrtc=typeof surface.RTCPeerConnection==='function'&&typeof surface.MediaStream==='function';
 return {
  unavailable:!secure?secureCallUnavailable:!webrtc||!media?browserCallUnavailable:null,
  webSocket:typeof surface.WebSocket==='function',
  // Availability signals only, not compatibility, actual throughput, or
  // proof of hardware acceleration. Neither API is used by calling.
  webTransport:secure&&typeof surface.WebTransport==='function',
  webCodecs:secure&&typeof surface.VideoEncoder==='function'&&typeof surface.VideoDecoder==='function',
  decodeProbe:secure&&typeof surface.navigator?.mediaCapabilities?.decodingInfo==='function',
 };
}

export function captureFailure(error:unknown,video:boolean):Error{
 // Return stable text, never device names, browser-supplied details, or
 // an automatic permission re-prompt / silent camera downgrade.
 const name=error&&typeof error==='object'&&'name' in error?error.name:null;
 if(name==='NotAllowedError'||name==='SecurityError')return Error(video?'Camera or microphone access was not granted. You can change browser permissions or use chat.':'Microphone access was not granted. You can change browser permissions or use chat.');
 if(name==='NotFoundError'||name==='OverconstrainedError')return Error(video?'No compatible camera or microphone. Try a voice call instead, or use chat.':'No compatible microphone. You can still use chat.');
 if(name==='NotReadableError'||name==='AbortError')return Error(video?'Camera or microphone could not start. Close other apps using them and retry, or use chat.':'Microphone could not start. Close other apps using it and retry, or use chat.');
 return Error('Could not start call media. You can still use chat.');
}
