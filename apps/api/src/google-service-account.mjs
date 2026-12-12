// Accept one encrypted runtime credential, without logging or exposing its contents.
// Base64 takes precedence; an invalid explicit value never falls back to a stale key.
export function googleServiceAccount(encoded,raw){
 try{
  let json;
  if(typeof encoded==='string'&&encoded.trim()){
   const value=encoded.trim();
   if(value.length>65536)return null;
   const decoded=Buffer.from(value,'base64');
   // Buffer.from silently skips invalid characters. Require a canonical encoding.
   if(decoded.toString('base64')!==value)return null;
   json=new TextDecoder('utf-8',{fatal:true}).decode(decoded);
  }else{
   if(typeof raw!=='string'||!raw.trim()||raw.length>49152)return null;
   json=raw;
  }
  const c=JSON.parse(json);
  if(!c||c.type!=='service_account'||typeof c.project_id!=='string'||!c.project_id.trim()||
   typeof c.client_email!=='string'||! /^[^\s@]+@[^\s@]+\.gserviceaccount\.com$/.test(c.client_email)||
   typeof c.private_key!=='string'||!c.private_key.startsWith('-----BEGIN PRIVATE KEY-----\n')||
   !c.private_key.trimEnd().endsWith('-----END PRIVATE KEY-----')||
   c.token_uri!=='https://oauth2.googleapis.com/token')return null;
  // Pass only the fields used by the service account client.
  return {type:c.type,project_id:c.project_id,client_email:c.client_email,private_key:c.private_key,token_uri:c.token_uri};
 }catch{return null}
}
