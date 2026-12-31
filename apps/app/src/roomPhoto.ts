// SD-054: bound source photos separately from the smaller upload payload.
// Native clients already resize and re-encode gallery images. Browser clients
// must not forward unsupported encodings or >20 MP originals to the API.
export const MAX_PHOTO_SOURCE=32*1024*1024;
export const MAX_ROOM_UPLOAD=10*1024*1024;
export async function prepareRoomPhoto(file:File):Promise<File>{
 if(!file.size||file.size>MAX_PHOTO_SOURCE)throw Error('Select a photo up to 32 MB.');
 const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
 const match=(offset:number,signature:number[])=>signature.every((byte,index)=>bytes[offset+index]===byte);
 const ascii=(offset:number,value:string)=>match(offset,Array.from(value,v=>v.charCodeAt(0)));
 const generic=!file.type||file.type==='application/octet-stream';
 const jpeg=(generic||file.type==='image/jpeg')&&match(0,[255,216,255]);
 const png=(generic||file.type==='image/png')&&match(0,[137,80,78,71,13,10,26,10]);
 const webp=(generic||file.type==='image/webp')&&ascii(0,'RIFF')&&ascii(8,'WEBP');
 const heif=['image/heic','image/heif'].includes(file.type)&&ascii(4,'ftyp');
 if(!jpeg&&!png&&!webp&&!heif)throw Error('Unsupported file content.');
 let image:CanvasImageSource;
 let width:number,height:number,release:()=>void;
 try{
  const bitmap=await createImageBitmap(file);
  image=bitmap;width=bitmap.width;height=bitmap.height;release=()=>bitmap.close();
 }catch{
  // Some browsers can display a photo format that createImageBitmap cannot decode.
  let url:string|undefined;
  try{
   url=URL.createObjectURL(file);
   const element=new Image();element.src=url;await element.decode();
   image=element;width=element.naturalWidth;height=element.naturalHeight;
   const objectURL=url;release=()=>URL.revokeObjectURL(objectURL);
  }catch{
   if(url)URL.revokeObjectURL(url);
   throw Error('Unable to read this photo. Choose JPEG or PNG, or use your phone’s native Schoolday app.');
  }
 }
 try{
  if(!width||!height)throw Error('Invalid photo.');
  // Preserve supported, bounded images and their existing preview/retry identity.
  if((jpeg||png)&&file.size<=MAX_ROOM_UPLOAD&&width*height<=20_000_000){
   if(!generic)return file;
   return new File([file],jpeg?'photo.jpg':'photo.png',{type:jpeg?'image/jpeg':'image/png'});
  }
  const ratio=Math.min(1,2048/Math.max(width,height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(width*ratio));
  canvas.height=Math.max(1,Math.round(height*ratio));
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('Unable to prepare photo.');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',0.85));
  if(!blob||blob.type!=='image/jpeg'||!blob.size||blob.size>MAX_ROOM_UPLOAD)throw Error('Unable to prepare a photo up to 10 MB.');
  return new File([blob],'photo.jpg',{type:'image/jpeg'});
 }finally{release()}
}
