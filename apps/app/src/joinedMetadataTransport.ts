// Match the native joined metadata transport's 512 KiB decoded response cap.
// An invalid or interrupted HTTP body is not a new offline authorization.
const maxBytes=512*1024;
export async function readJoinedMetadataResponse(response:Response):Promise<Record<string,unknown>>{
 const body=response.body;
 if(!body)throw Error('Missing metadata response');
 const reader=body.getReader();
 let done=false;
 try{
  const declared=response.headers.get('Content-Length');
  if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>maxBytes))throw Error('Invalid metadata response size');
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let size=0,text='';
  while(true){
   const part=await reader.read();
   if(part.done){done=true;break}
   if(part.value.byteLength>maxBytes-size)throw Error('Invalid metadata response size');
   size+=part.value.byteLength;
   text+=decoder.decode(part.value,{stream:true});
  }
  text+=decoder.decode();
  const json:unknown=JSON.parse(text);
  if(!json||typeof json!=='object'||Array.isArray(json))throw Error('Invalid metadata response');
  return json as Record<string,unknown>;
 }finally{
  if(!done)await reader.cancel().catch(()=>{});
  reader.releaseLock();
 }
}
