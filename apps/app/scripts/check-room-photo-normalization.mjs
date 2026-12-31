// SD-054: exercise the actual web photo preparation code in isolated Chromium.
// No account, camera permission, device media, or production service is used.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import {createServer} from 'node:http';
import {chromium} from 'playwright';

const script=stripTypeScriptTypes(await readFile(new URL('../src/roomPhoto.ts',import.meta.url),'utf8'),{mode:'strip'});
const server=createServer((req,res)=>{
 if(req.url==='/photo.js'){res.writeHead(200,{'Content-Type':'text/javascript'});return res.end(script);}
 res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>SD-054 fixture</title>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await chromium.launch({headless:true,...((process.env.SCHOOLDAY_TEST_CHROMIUM||process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE)?{executablePath:process.env.SCHOOLDAY_TEST_CHROMIUM||process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE}:{})});
 const context=await browser.newContext({serviceWorkers:'block'});
 const external=[];
 await context.route('**/*',route=>{if(new URL(route.request().url()).origin===origin)return route.continue();external.push(route.request().url());return route.abort();});
 const page=await context.newPage();
 await page.goto(origin);
 const result=await page.evaluate(async()=>{
  const {prepareRoomPhoto,MAX_ROOM_UPLOAD,MAX_PHOTO_SOURCE}=await import('/photo.js');
  const make=async(width,height,type)=>{
   const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
   const ctx=canvas.getContext('2d');ctx.fillStyle='#0a80d1';ctx.fillRect(0,0,width,height);
   const blob=await new Promise(resolve=>canvas.toBlob(resolve,type,0.9));
   return new File([blob],'fixture.'+(type==='image/jpeg'?'jpg':type.split('/')[1]),{type});
  };
  const png=await make(16,12,'image/png'),jpeg=await make(16,12,'image/jpeg');
  const a=await prepareRoomPhoto(png), b=await prepareRoomPhoto(jpeg);
  const generic=await prepareRoomPhoto(new File([jpeg],'camera',{type:''}));
  const webp=await make(12,8,'image/webp'), converted=await prepareRoomPhoto(webp);
  const dims=await createImageBitmap(converted);const convertedDimensions=[dims.width,dims.height];dims.close();
  // A high-resolution camera JPEG is small on disk but above API pixel limits.
  const high=await make(5000,4100,'image/jpeg'), resized=await prepareRoomPhoto(high), bitmap=await createImageBitmap(resized);
  const highDimensions=[bitmap.width,bitmap.height];bitmap.close();
  // Generate an actual high-entropy PNG so the original exceeds 10 MB.
  const canvas=document.createElement('canvas');canvas.width=2048;canvas.height=2048;
  const context=canvas.getContext('2d'),pixels=context.createImageData(2048,2048);
  let seed=123456789;
  for(let i=0;i<pixels.data.length;i++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;pixels.data[i]=seed&255;}
  context.putImageData(pixels,0,0);
  const largeBlob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(largeBlob.size<=MAX_ROOM_UPLOAD)throw Error('Large fixture did not exceed upload limit');
  const large=new File([largeBlob],'large.png',{type:'image/png'});
  const bounded=await prepareRoomPhoto(large);
  const rejects=[];
  for(const bad of [
   new File([], 'zero.jpg',{type:'image/jpeg'}),
   new File([new Uint8Array(MAX_PHOTO_SOURCE+1)],'oversized.jpg',{type:'image/jpeg'}),
   new File(['not an image'],'invalid.png',{type:'image/png'}),
   new File([Uint8Array.of(255,216,255,0)],'broken.jpg',{type:'image/jpeg'})
  ]){try{await prepareRoomPhoto(bad);rejects.push(false)}catch{rejects.push(true)}}
  return {samePNG:a===png,sameJPEG:b===jpeg,genericType:generic.type,convertedType:converted.type,convertedDimensions,
   highType:resized.type,highDimensions,largeType:bounded.type,largeSize:bounded.size,
   limit:MAX_ROOM_UPLOAD,rejects};
 });
 assert.equal(result.samePNG,true);
 assert.equal(result.sameJPEG,true);
 assert.equal(result.genericType,'image/jpeg');
 assert.equal(result.convertedType,'image/jpeg');
 assert.deepEqual(result.convertedDimensions,[12,8]);
 assert.equal(result.highType,'image/jpeg');
 assert.equal(Math.max(...result.highDimensions),2048);
 assert.equal(result.largeType,'image/jpeg');
 assert.ok(result.largeSize>0&&result.largeSize<=result.limit);
 assert.deepEqual(result.rejects,[true,true,true,true]);
 assert.deepEqual(external,[]);
 console.log('SD-054: actual Chromium photo normalization passed (JPEG, PNG, WebP, 20.5 MP camera image, large original, invalid/oversize rejection; no egress).');
}finally{try{await browser?.close()}finally{await new Promise(resolve=>server.close(resolve))}}
