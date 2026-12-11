// Accept one encrypted runtime credential, without logging or exposing its contents.
// Base64 takes precedence; an invalid explicit value never falls back to a stale key.
export function fcmCredentials(env=process.env){
 const encoded=env.SCHOOLDAY_FCM_SERVICE_ACCOUNT_BASE64;
 const raw=env.SCHOOLDAY_FCM_SERVICE_ACCOUNT_JSON;
 const project=env.SCHOOLDAY_FCM_PROJECT_ID;
 if(typeof project!=='string'||!project.trim())return null;
 try{
  let json;
  if(typeof encoded==='string'&&encoded.trim()){
   const value=encoded.trim();
   if(value.length>65536||! /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))return null;
   const decoded=Buffer.from(value,'base64');
   if(decoded.toString('base64')!==value)return null;
   json=decoded.toString('utf8');
  }else{
   if(typeof raw!=='string'||!raw.trim()||raw.length>49152)return null;
   json=raw;
  }
  const c=JSON.parse(json);
  if(!c||c.type!=='service_account'||c.project_id!==project||
   typeof c.client_email!=='string'||! /^[^\s@]+@[^\s@]+\.iam\.gserviceaccount\.com$/.test(c.client_email)||
   typeof c.private_key!=='string'||!c.private_key.startsWith('-----BEGIN PRIVATE KEY-----\n')||
   !c.private_key.trimEnd().endsWith('-----END PRIVATE KEY-----')||
   c.token_uri!=='https://oauth2.googleapis.com/token')return null;
  // Pass only the fields used by the service account client.
  return {type:c.type,project_id:c.project_id,client_email:c.client_email,private_key:c.private_key,token_uri:c.token_uri};
 }catch{return null}
}
