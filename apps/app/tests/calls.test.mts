import test from 'node:test';
import assert from 'node:assert/strict';
import {newRoom,parseSignal,relayAddress} from '../src/callProtocol.ts';
test('private code is random and 256-bit',()=>{const a=newRoom();assert.match(a,/^[a-f0-9]{64}$/);assert.notEqual(a,newRoom())});
test('strict SDP type and size',()=>{assert.deepEqual(parseSignal('{"type":"offer","sdp":"v=0"}'),{type:'offer',sdp:'v=0'});for(const v of ['{}','null','{"type":"candidate","sdp":"v=0"}','{"type":"answer","sdp":"wrong"}','x'.repeat(65537)])assert.throws(()=>parseSignal(v))});
test('secure signalling URLs and local development',()=>{assert.equal(relayAddress('wss://example.invalid/calls'),'wss://example.invalid/calls');assert.equal(relayAddress('ws://localhost:8788/calls'),'ws://localhost:8788/calls');for(const v of ['ws://example.invalid','https://example.invalid','wss://a:b@example.invalid','wss://example.invalid/?secret=1'])assert.throws(()=>relayAddress(v))});
