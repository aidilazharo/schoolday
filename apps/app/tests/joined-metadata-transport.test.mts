import assert from 'node:assert/strict';
import test from 'node:test';
import {readJoinedMetadataResponse} from '../src/joinedMetadataTransport.ts';

const encoder=new TextEncoder();
const response=(chunks:Uint8Array[],init:ResponseInit={})=>new Response(new ReadableStream<Uint8Array>({
 start(controller){for(const chunk of chunks)controller.enqueue(chunk);controller.close()}
}),init);

test('metadata transport accepts bounded strict UTF-8 across chunk boundaries',async()=>{
 const bytes=encoder.encode(JSON.stringify({name:'学校'}));
 assert.deepEqual(await readJoinedMetadataResponse(response([bytes.slice(0,11),bytes.slice(11)])),{name:'学校'});
});
test('metadata transport rejects oversized streamed and declared responses',async()=>{
 const oversized=new Uint8Array(512*1024+1);
 await assert.rejects(readJoinedMetadataResponse(response([oversized.subarray(0,512*1024),oversized.subarray(512*1024)])));
 await assert.rejects(readJoinedMetadataResponse(new Response('{}',{headers:{'Content-Length':String(oversized.length)}})));
});
test('metadata transport rejects invalid UTF-8, malformed JSON, and non-object JSON',async()=>{
 for(const bytes of [Uint8Array.of(123,34,120,34,58,34,0xc0,0xaf,34,125),encoder.encode('{'),encoder.encode('null'),encoder.encode('[]')]){
  await assert.rejects(readJoinedMetadataResponse(response([bytes])));
 }
});
test('metadata transport cancels an excessive stream rather than reading remaining chunks',async()=>{
 let cancelled=false;
 const stream=new ReadableStream<Uint8Array>({pull(controller){controller.enqueue(new Uint8Array(512*1024+1))},cancel(){cancelled=true}});
 await assert.rejects(readJoinedMetadataResponse(new Response(stream)));
 assert.equal(cancelled,true);
});
