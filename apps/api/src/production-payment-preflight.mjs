// Read-only production provider preflight. Never creates a checkout, consumes a
// purchase, settles an order, prints a credential, or enables live charging.
import {createPrivateKey, sign} from 'node:crypto';
import {googleServiceAccount} from './google-service-account.mjs';

const bundle='com.schoolday.aidilazhar';
const products=Array.from({length:10},(_,i)=>'points_'+(i+1)*100);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function credentials(env){
 const stripe=/^(?:sk|rk)_live_[A-Za-z0-9]+$/.test(env.STRIPE_SECRET_KEY||'')&&/^whsec_[A-Za-z0-9]+$/.test(env.STRIPE_WEBHOOK_SECRET||'');
 let google=googleServiceAccount(env.SCHOOLDAY_GOOGLE_BILLING_B64,env.SCHOOLDAY_GOOGLE_BILLING_SERVICE_ACCOUNT_JSON);
 try{if(!google||createPrivateKey(google.private_key).asymmetricKeyType!=='rsa')google=null}catch{google=null}
 let apple=null;
 try{
  if(!/^[A-Z0-9]{10}$/.test(env.SCHOOLDAY_APPLE_IAP_KEY_ID||'')||!uuid.test(env.SCHOOLDAY_APPLE_IAP_ISSUER_ID||''))throw Error();
  const key=createPrivateKey((env.SCHOOLDAY_APPLE_IAP_KEY_PEM||'').replace(/\\n/g,'\n'));
  if(key.asymmetricKeyType!=='ec'||key.asymmetricKeyDetails?.namedCurve!=='prime256v1')throw Error();
  apple=key;
 }catch{}
 return {stripe,google,apple};
}

function appleToken(env,key,now){
 const encode=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
 const iat=Math.floor(now/1000);
 const data=encode({alg:'ES256',kid:env.SCHOOLDAY_APPLE_IAP_KEY_ID,typ:'JWT'})+'.'+encode({iss:env.SCHOOLDAY_APPLE_IAP_ISSUER_ID,iat,exp:iat+300,aud:'appstoreconnect-v1',bid:bundle});
 return data+'.'+sign('sha256',Buffer.from(data),{key,dsaEncoding:'ieee-p1363'}).toString('base64url');
}

export function productionCredentialStatus(env=process.env){
 const c=credentials(env);
 return {mode:env.SCHOOLDAY_PAYMENTS_MODE==='production'?'production':env.SCHOOLDAY_PAYMENTS_MODE==='sandbox'?'sandbox':'disabled',stripe:c.stripe,google:!!c.google,apple:!!c.apple};
}

async function request(fetchImpl,url,token,init={}){
 const r=await fetchImpl(url,{...init,headers:{...init.headers,Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!r.ok)return {status:'http_error',httpStatus:r.status};
 return {status:'ok',body:await r.json()};
}

async function probe(ready,work){
 if(!ready)return {status:'invalid_configuration'};
 try{return await work()}catch{return {status:'unavailable'}}
}

export async function productionPaymentPreflight({env=process.env,fetchImpl=fetch,getGoogleToken,now=Date.now()}={}){
 const c=credentials(env),mode=productionCredentialStatus(env).mode;
 if(mode!=='production')return {mode,providerAuthenticationReady:false,liveChargingEnabled:false,providers:{stripe:{status:'skipped'},google:{status:'skipped'},apple:{status:'skipped'}}};
 const [stripe,google,apple]=await Promise.all([
  probe(c.stripe,async()=>{
   const r=await request(fetchImpl,'https://api.stripe.com/v1/checkout/sessions?limit=1',env.STRIPE_SECRET_KEY);
   if(r.status!=='ok')return r;
   if(!Array.isArray(r.body?.data)||r.body.data.some(x=>x.livemode!==true))return {status:'unexpected_response'};
   return {status:'ok',scope:'checkout_read',webhookSignatureVerified:false};
  }),
  probe(c.google,async()=>{
   if(typeof getGoogleToken!=='function')return {status:'unavailable'};
   const token=await getGoogleToken(c.google);
   if(typeof token!=='string'||!token)return {status:'unavailable'};
   const found=new Set(),seen=new Set();
   let page='';
   for(let i=0;i<20;i++){
    const query=new URLSearchParams({pageSize:'100'});
    if(page)query.set('pageToken',page);
    const r=await request(fetchImpl,'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/'+bundle+'/oneTimeProducts?'+query,token);
    if(r.status!=='ok')return r;
    if(!r.body||typeof r.body!=='object'||(r.body.oneTimeProducts!==undefined&&!Array.isArray(r.body.oneTimeProducts)))return {status:'unexpected_response'};
    for(const p of r.body.oneTimeProducts||[])if(p.packageName===bundle&&products.includes(p.productId))found.add(p.productId);
    page=r.body.nextPageToken||'';
    if(!page)return {status:found.size===products.length?'ok':'catalog_incomplete',scope:'catalog_read',missingProducts:products.filter(p=>!found.has(p))};
    if(typeof page!=='string'||seen.has(page))return {status:'unexpected_response'};
    seen.add(page);
   }
   return {status:'pagination_limit'};
  }),
  probe(c.apple,async()=>{
   const r=await request(fetchImpl,'https://api.storekit.apple.com/inApps/v1/notifications/history',appleToken(env,c.apple,now),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({startDate:now-86400000,endDate:now})});
   if(r.status!=='ok')return r;
   if(!Array.isArray(r.body?.notificationHistory))return {status:'unexpected_response'};
   return {status:'ok',scope:'notification_history_read',signedTransactionVerified:false};
  })
 ]);
 const providers={stripe,google,apple};
 return {mode,providerAuthenticationReady:Object.values(providers).every(p=>p.status==='ok'),liveChargingEnabled:false,providers};
}
