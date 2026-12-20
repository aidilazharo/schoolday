import test from 'node:test';
import assert from 'node:assert/strict';
import {browserCalling,browserCallUnavailable,captureFailure,secureCallUnavailable} from '../src/browserCalling.ts';

test('calling needs only secure WebRTC media, not WebTransport, WebCodecs or hardware probe',()=>{
 const never=()=>{throw Error('a passive probe must not call any browser API')};
 const baseline={isSecureContext:true,RTCPeerConnection:never,MediaStream:never,navigator:{mediaDevices:{getUserMedia:never}}};
 assert.deepEqual(browserCalling(baseline),{unavailable:null,webSocket:false,webTransport:false,webCodecs:false,decodeProbe:false});
 assert.deepEqual(browserCalling({...baseline,WebSocket:never,WebTransport:never,VideoEncoder:never,VideoDecoder:never,navigator:{...baseline.navigator,mediaCapabilities:{decodingInfo:never}}}),{
  unavailable:null,webSocket:true,webTransport:true,webCodecs:true,decodeProbe:true
 });
 assert.equal(browserCalling({...baseline,VideoDecoder:never}).webCodecs,false);
 assert.equal(browserCalling({...baseline,RTCPeerConnection:undefined}).unavailable,browserCallUnavailable);
 assert.equal(browserCalling({...baseline,MediaStream:{}}).unavailable,browserCallUnavailable);
 assert.equal(browserCalling({...baseline,navigator:{}}).unavailable,browserCallUnavailable);
 assert.equal(browserCalling({...baseline,isSecureContext:false}).unavailable,secureCallUnavailable);
});

test('capture denial or missing device offers explicit fallback without leaking device details',()=>{
 const detail='Sensitive camera model and browser text';
 assert.match(captureFailure({name:'NotAllowedError',message:detail},false).message,/^Microphone access was not granted/);
 assert.match(captureFailure({name:'NotFoundError',message:detail},true).message,/Try a voice call instead/);
 assert.match(captureFailure({name:'NotReadableError',message:detail},true).message,/Close other apps/);
 assert.doesNotMatch(captureFailure({name:'UnknownError',message:detail},true).message,/Sensitive/);
 assert.match(captureFailure(undefined,false).message,/use chat/);
});
