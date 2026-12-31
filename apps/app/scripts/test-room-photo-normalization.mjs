// Unit test of the format/size policy; decoded dimensions and encoding are
// deterministic stand-ins. Actual decoding is tested by check-room-photo-normalization.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {prepareRoomPhoto,MAX_PHOTO_SOURCE,MAX_ROOM_UPLOAD} from '../src/roomPhoto.ts';

const jpeg=Uint8Array.of(255,216,255,0,0,0,0,0,0,0,0,0);
const png=Uint8Array.of(137,80,78,71,13,10,26,10,0,0,0,0);
const webp=Uint8Array.of(82,73,70,70,0,0,0,0,87,69,66,80);
const heic=Uint8Array.of(0,0,0,20,102,116,121,112,104,101,105,99);
const make=(type,header,more=0)=>new File([header,new Uint8Array(more)],'fixture',{type});
let dims=[640,480], closed=0, canvas, failDecode=false;
globalThis.createImageBitmap=async()=>{if(failDecode)throw Error('unsupported');return {width:dims[0],height:dims[1],close(){closed++}}};
globalThis.document={createElement(name){assert.equal(name,'canvas');return canvas={
 width:0,height:0,getContext:()=>({fillRect(){},drawImage(){}}),
 toBlob(callback,type){assert.equal(type,'image/jpeg');callback(new Blob([jpeg],{type}))}
}}};
test('supported bounded JPEG and PNG keep original payload identity',async()=>{
 const a=make('image/jpeg',jpeg), b=make('image/png',png);
 assert.equal(await prepareRoomPhoto(a),a);
 assert.equal(await prepareRoomPhoto(b),b);
 assert.equal(closed,2);
});
test('generic MIME from a photo picker uses confirmed image signatures',async()=>{
 const a=await prepareRoomPhoto(make('',jpeg));
 assert.equal(a.type,'image/jpeg');assert.equal(a.name,'photo.jpg');
 const b=await prepareRoomPhoto(make('application/octet-stream',png));
 assert.equal(b.type,'image/png');assert.equal(b.name,'photo.png');
 await assert.rejects(prepareRoomPhoto(make('',heic)),/Unsupported file content/);
});
test('webp and browser-decodable HEIC normalize to JPEG',async()=>{
 for(const [type,header] of [['image/webp',webp],['image/heic',heic]]){
  const file=await prepareRoomPhoto(make(type,header));
  assert.equal(file.type,'image/jpeg');assert.equal(file.name,'photo.jpg');
  assert.ok(file.size<=MAX_ROOM_UPLOAD);
 }
});
test('large original and high-megapixel camera photos become bounded uploads',async()=>{
 dims=[5000,4100];
 const camera=await prepareRoomPhoto(make('image/jpeg',jpeg));
 assert.equal(camera.type,'image/jpeg');
 assert.equal(canvas.width,2048);assert.equal(canvas.height,1679);
 dims=[100,100];
 const original=await prepareRoomPhoto(make('image/png',png,MAX_ROOM_UPLOAD));
 assert.equal(original.type,'image/jpeg');
 assert.ok(original.size<=MAX_ROOM_UPLOAD);
});
test('invalid format, oversized and undecodable photos cannot become sendable',async()=>{
 await assert.rejects(prepareRoomPhoto(make('image/jpeg',png)),/Unsupported file content/);
 await assert.rejects(prepareRoomPhoto(make('image/png',png,MAX_PHOTO_SOURCE)),/32 MB/);
 await assert.rejects(prepareRoomPhoto(new File([],'empty.png',{type:'image/png'})),/32 MB/);
 failDecode=true;
 await assert.rejects(prepareRoomPhoto(make('image/heic',heic)),/Unable to read this photo/);
 failDecode=false;
});
