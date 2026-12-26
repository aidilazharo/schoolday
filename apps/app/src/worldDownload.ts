// The native sandbox does not import this web transport.
export async function downloadReturnPass(signal:AbortSignal){
 const url=new URL((import.meta.env.BASE_URL||'/')+'return-pass-v1.json',location.origin);
 if(url.origin!==location.origin || url.protocol!=='https:')throw Error('Secure catalogue unavailable');
 const response=await fetch(url,{signal,credentials:'omit',redirect:'error',mode:'same-origin',referrerPolicy:'no-referrer',cache:'no-store'});
 const reader=response.body?.getReader();
 if(!reader)throw Error('Empty response');
 try{
  if(response.status!==200 || response.redirected || response.url!==url.href ||
    response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')
   throw Error('Unexpected catalogue response');
  const bytes=new Uint8Array(1024);
  let size=0;
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   if(value.length>bytes.length-size)throw Error('Pack too large');
   bytes.set(value,size);
   size+=value.length;
  }
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes.subarray(0,size));
 }finally{await reader.cancel().catch(()=>{});}
}
