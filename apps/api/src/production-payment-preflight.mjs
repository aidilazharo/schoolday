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

const safeReasons=new Set(['SERVICE_DISABLED','PERMISSION_DENIED','ACCESS_TOKEN_SCOPE_INSUFFICIENT','IAM_PERMISSION_DENIED','API_KEY_SERVICE_BLOCKED','RATE_LIMIT_EXCEEDED','RESOURCE_EXHAUSTED','UNAUTHENTICATED','NOT_FOUND']);
const safeNetworkCodes=new Set(['ETIMEDOUT','ECONNRESET','ECONNREFUSED','ENOTFOUND','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT']);
function unavailable(error,stage){
 const code=error?.cause?.code??error?.code;
 const reason=safeNetworkCodes.has(code)?code:error?.name==='TimeoutError'?'timeout':error?.name==='AbortError'?'aborted':'request_failed';
 return {status:'unavailable',stage,reason};
}
async function request(fetchImpl,url,token,init={}){
 let r;
 try{r=await fetchImpl(url,{...init,headers:{...init.headers,Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(10000)})}
 catch(error){return unavailable(error,'provider_request')}
 if(r.status===204)return {status:'no_content',httpStatus:204};
 let body;
 try{body=await r.json()}catch{return r.ok?{status:'unexpected_response',httpStatus:r.status,reason:'invalid_json'}:{status:'http_error',httpStatus:r.status}}
 if(!r.ok){
  const reasons=new Set();
  if(safeReasons.has(body?.error?.status))reasons.add(body.error.status);
  for(const detail of Array.isArray(body?.error?.details)?body.error.details:[])if(safeReasons.has(detail?.reason))reasons.add(detail.reason);
  const code=body?.errorCode;
  return {status:'http_error',httpStatus:r.status,...(reasons.size?{reasons:[...reasons]}:{}),...(Number.isSafeInteger(code)&&code>=1000000&&code<=9999999?{providerErrorCode:code}:{})};
 }
 return {status:'ok',body};
}

async function probe(ready,work){
 if(!ready)return {status:'invalid_configuration'};
 try{return await work()}catch(error){return unavailable(error,'provider_check')}
}

export function checkoutFlags(env=process.env){
 return Object.fromEntries(['stripe','google','apple'].map(name=>[name,env.SCHOOLDAY_PAYMENTS_MODE==='production'&&env['SCHOOLDAY_'+name.toUpperCase()+'_LIVE_CHECKOUT']==='true']));
}
export function summarizeProviders(providers,env){
 const enabled=checkoutFlags(env);
 const authenticationByProvider=Object.fromEntries(['stripe','google','apple'].map(name=>[name,providers[name].status==='ok']));
 const configuredAndAuthenticated=Object.fromEntries(Object.keys(enabled).map(name=>[name,enabled[name]&&authenticationByProvider[name]]));
 const availableProviders=Object.keys(configuredAndAuthenticated).filter(name=>configuredAndAuthenticated[name]);
 return {providerAuthenticationReady:Object.values(authenticationByProvider).every(Boolean),anyProviderAuthenticationReady:Object.values(authenticationByProvider).some(Boolean),authenticationByProvider,checkoutEnabledByProvider:enabled,configuredAndAuthenticated,availableProviders};
}
export async function productionPaymentPreflight({env=process.env,fetchImpl=fetch,getGoogleToken,now=Date.now()}={}){
 const c=credentials(env),mode=productionCredentialStatus(env).mode;
 if(mode!=='production'){
  const providers={stripe:{status:'skipped'},google:{status:'skipped'},apple:{status:'skipped'}};
  return {mode,...summarizeProviders(providers,env),liveChargingEnabled:false,liveTransactionVerified:false,providers};
 }
 const [stripe,google,apple,appleSandbox]=await Promise.all([
  probe(c.stripe,async()=>{
   const r=await request(fetchImpl,'https://api.stripe.com/v1/checkout/sessions?limit=1',env.STRIPE_SECRET_KEY);
   if(r.status!=='ok')return r;
   if(!Array.isArray(r.body?.data)||r.body.data.some(x=>x.livemode!==true))return {status:'unexpected_response'};
   return {status:'ok',scope:'checkout_read',webhookSignatureVerified:false};
  }),
  probe(c.google,async()=>{
   if(typeof getGoogleToken!=='function')return {status:'unavailable',stage:'oauth',reason:'token_client_unavailable'};
   let token;
   try{token=await getGoogleToken(c.google)}catch(error){return unavailable(error,'oauth')}
   if(typeof token!=='string'||!token)return {status:'unavailable',stage:'oauth',reason:'token_missing'};
   const found=new Set(),seen=new Set();
   let page='';
   for(let i=0;i<20;i++){
    const query=new URLSearchParams({pageSize:'100'});
    if(page)query.set('pageToken',page);
    const r=await request(fetchImpl,'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/'+bundle+'/oneTimeProducts?'+query,token);
    if(r.status==='no_content')return {status:'catalog_incomplete',scope:'catalog_read',httpStatus:204,reason:'empty_catalog_response',missingProducts:products.filter(p=>!found.has(p))};
    if(r.status!=='ok')return {...r,stage:r.stage??'catalogue'};
    if(!r.body||typeof r.body!=='object'||Array.isArray(r.body)||(r.body.oneTimeProducts!==undefined&&!Array.isArray(r.body.oneTimeProducts)))return {status:'unexpected_response',stage:'catalogue'};
    for(const p of r.body.oneTimeProducts||[])if(p.packageName===bundle&&products.includes(p.productId))found.add(p.productId);
    page=r.body.nextPageToken||'';
    if(!page)return {status:found.size===products.length?'ok':'catalog_incomplete',scope:'catalog_read',missingProducts:products.filter(p=>!found.has(p))};
    if(typeof page!=='string'||seen.has(page))return {status:'unexpected_response'};
    seen.add(page);
   }
   return {status:'pagination_limit'};
  }),
  ...['api.storekit.apple.com','api.storekit-sandbox.apple.com'].map(host=>probe(c.apple,async()=>{
   const r=await request(fetchImpl,'https://'+host+'/inApps/v1/notifications/history',appleToken(env,c.apple,now),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({startDate:now-86400000,endDate:now})});
   if(r.status!=='ok')return r;
   if(!Array.isArray(r.body?.notificationHistory))return {status:'unexpected_response'};
   return {status:'ok',scope:'notification_history_read',signedTransactionVerified:false};
  }))
 ]);
 const providers={stripe,google,apple};
 const appleDiagnostic=apple.status==='ok'?'production_authenticated':apple.httpStatus===401&&appleSandbox.status==='ok'?'production_access_rejected_sandbox_authenticated':'production_unverified';
 return {mode,...summarizeProviders(providers,env),liveChargingEnabled:false,liveTransactionVerified:false,providers,appleSandbox,appleDiagnostic};
}
