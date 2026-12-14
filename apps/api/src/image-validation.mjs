// Only newly encoded JPEG/PNG pixels are stored. No original bytes or user metadata
// are preserved. This is image sanitization, not antivirus or content moderation.
export const MAX_IMAGE_PIXELS=20_000_000;
export const MAX_IMAGE_EDGE=2048;
const MAX_BYTES=10*1024*1024;
let sharpPromise;
function loadSharp(){
 return sharpPromise??=import('sharp').then(m=>m.default);
}
export async function sanitizeImage(bytes,type){
 if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>MAX_BYTES||!['image/jpeg','image/png'].includes(type))throw Error('Unsupported image');
 const sharp=await loadSharp();
 const image=sharp(bytes,{failOn:'warning',limitInputPixels:MAX_IMAGE_PIXELS,sequentialRead:true,animated:false});
 const meta=await image.metadata();
 const format=type==='image/jpeg'?'jpeg':'png';
 if(meta.format!==format||!Number.isInteger(meta.width)||!Number.isInteger(meta.height)||meta.width<1||meta.height<1||
    meta.width*meta.height>MAX_IMAGE_PIXELS||(meta.pages??1)!==1)throw Error('Unsupported image dimensions or format');
 // Sharp strips metadata by default; rotate based on EXIF before discarding it.
 const pipeline=image.rotate().resize({width:MAX_IMAGE_EDGE,height:MAX_IMAGE_EDGE,fit:'inside',withoutEnlargement:true}).timeout({seconds:12});
 const output=await (format==='jpeg'?pipeline.jpeg({quality:85}):pipeline.png({compressionLevel:6})).toBuffer();
 if(!output.length||output.length>MAX_BYTES)throw Error('Sanitized image too large');
 return output;
}
export async function verifyImageValidator(){
 const sharp=await loadSharp();
 for(const type of ['image/jpeg','image/png']){
  const source=sharp({create:{width:2,height:2,channels:3,background:'#ffffff'}});
  const bytes=await (type==='image/jpeg'?source.jpeg():source.png()).toBuffer();
  await sanitizeImage(bytes,type);
 }
 return true;
}
