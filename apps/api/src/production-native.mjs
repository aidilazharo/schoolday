import {createPrivateKey,sign,createHash} from 'node:crypto';
import {GoogleAuth} from 'google-auth-library';
import {googleServiceAccount} from './google-service-account.mjs';
import {recordVerifiedPurchase,recordVerifiedAdjustment,hasVerifiedPurchaseAuthorization} from './production-settlement.mjs';
const bundle='com.schoolday.aidilazhar', googleBase='https://androidpublisher.googleapis.com/androidpublisher/v3/applications/'+bundle;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const txId=/^\d{1,30}$/,orderId=/^GPA\.[0-9-]{10,80}$/;
const tokenPattern=/^[A-Za-z0-9_.~:/+=-]{10,4096}$/;
const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
function appleKey(env){try{return createPrivateKey(env.SCHOOLDAY_APPLE_IAP_KEY_PEM.replace(/\\n/g,'\n'))}catch{return null}}
function googleKey(env){try{const a=googleServiceAccount(env.SCHOOLDAY_GOOGLE_BILLING_B64,env.SCHOOLDAY_GOOGLE_BILLING_SERVICE_ACCOUNT_JSON);return a&&createPrivateKey(a.private_key).asymmetricKeyType==='rsa'?a:null}catch{return null}}
export function nativeProviders(env){
 return {apple:env.SCHOOLDAY_APPLE_LIVE_CHECKOUT==='true'&&!!env.SCHOOLDAY_APPLE_IAP_KEY_ID&&!!env.SCHOOLDAY_APPLE_IAP_ISSUER_ID&&appleKey(env)?.asymmetricKeyType==='ec',
 google:env.SCHOOLDAY_GOOGLE_LIVE_CHECKOUT==='true'&&!!googleKey(env)};
}
async function json(url,headers,fail,method='GET'){
 let r;try{r=await fetch(url,{method,headers,redirect:'error',signal:AbortSignal.timeout(10000)})}catch{fail(503,'Store verification unavailable')}
 if(!r.ok)fail(503,'Store verification unavailable');
 if(method==='POST')return {};
 try{return await r.json()}catch{fail(503,'Invalid store response')}
}
function jwt(env,now){const data=enc({alg:'ES256',kid:env.SCHOOLDAY_APPLE_IAP_KEY_ID,typ:'JWT'})+'.'+enc({iss:env.SCHOOLDAY_APPLE_IAP_ISSUER_ID,iat:Math.floor(now/1000),exp:Math.floor(now/1000)+300,aud:'appstoreconnect-v1',bid:bundle});return data+'.'+sign('sha256',Buffer.from(data),{key:appleKey(env),dsaEncoding:'ieee-p1363'}).toString('base64url')}
async function apple(env,id,clock,fail){
 if(!txId.test(id)||!appleKey(env))fail(503,'Apple verification unavailable');
 // Trust only a direct, authenticated Apple HTTPS response, never a client-supplied JWS.
 const data=await json('https://api.storekit.apple.com/inApps/v1/transactions/'+id,{Authorization:'Bearer '+jwt(env,clock())},fail);
 try{const parts=data.signedTransactionInfo.split('.');if(parts.length!==3)throw Error();return JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'))}catch{fail(503,'Invalid Apple transaction response')}
}
async function googleHeaders(env,fail){const credentials=googleKey(env);if(!credentials)fail(503,'Google verification unavailable');try{const auth=new GoogleAuth({credentials,scopes:['https://www.googleapis.com/auth/androidpublisher']});const access=await auth.getAccessToken();if(!access)throw Error();return {Authorization:'Bearer '+access}}catch{fail(503,'Google verification unavailable')}}
export function moneyMinor(m){if(m?.currencyCode!=='MYR'||!/^\d+$/.test(String(m.units??0))||!Number.isInteger(m.nanos??0)||(m.nanos??0)<0||(m.nanos??0)>=1e9||(m.nanos??0)%1e7)return null;const n=Number(m.units??0)*100+(m.nanos??0)/1e7;return Number.isSafeInteger(n)&&n>=0&&n<=2147483647?n:null}
export function appleBound(t,id,user,product){return t?.environment==='Production'&&t.bundleId===bundle&&t.transactionId===id&&t.appAccountToken?.toLowerCase()===user&&t.productId===product&&t.type==='Consumable'&&t.quantity===1&&t.currency==='MYR'&&Number.isSafeInteger(t.price)&&t.price>0&&t.price%10===0}
export function googleBound(p,user,product){return p?.purchaseStateContext?.purchaseState==='PURCHASED'&&!p.testPurchaseContext&&p.obfuscatedExternalAccountId===user&&orderId.test(p.orderId||'')&&p.productLineItem?.length===1&&p.productLineItem[0].productId===product&&p.productLineItem[0].productOfferDetails?.quantity===1}
const lock=(db,id)=>db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['live-wallet:'+id]);
export async function nativeVerify({path,b,user,pool,one,transaction,send,res,fail,clock,env,packages}){
 const provider=path.includes('/apple/')?'apple':'google',product=packages.find(x=>x.id===b.productId);
 if(!product||!uuid.test(user.id))fail(400,'Invalid purchase');
 // Recovery of a previously settled purchase remains possible when new sales are paused.
 let receipt,amount,consume,consumed=false;
 if(provider==='apple'){
  if(typeof b.transactionId!=='string'||!txId.test(b.transactionId))fail(400,'Invalid transaction');
  const t=await apple(env,b.transactionId,clock,fail);
  if(!appleBound(t,b.transactionId,user.id,product.id)||t.revocationDate)fail(409,'Not an account-bound live Apple purchase');
  receipt=t.transactionId;amount=t.price/10;
 }else{
  if(typeof b.token!=='string'||!tokenPattern.test(b.token))fail(400,'Invalid token');
  const headers=await googleHeaders(env,fail),token=encodeURIComponent(b.token);
  const p=await json(googleBase+'/purchases/productsv2/tokens/'+token,headers,fail);
  if(!googleBound(p,user.id,product.id))fail(409,'Not an account-bound live Google purchase');
  const o=await json(googleBase+'/orders/'+encodeURIComponent(p.orderId),headers,fail);
  if(o.orderId!==p.orderId||o.purchaseToken!==b.token||o.state!=='PROCESSED'||o.lineItems?.length!==1||o.lineItems[0].productId!==product.id)fail(409,'Google order unavailable or refunded');
  receipt=p.orderId;amount=moneyMinor(o.total);
  consumed=p.productLineItem[0].productOfferDetails?.consumptionState==='CONSUMPTION_STATE_CONSUMED';
  consume=()=>json(googleBase+'/purchases/products/'+encodeURIComponent(product.id)+'/tokens/'+token+':consume',headers,fail,'POST');
 }
 if(!Number.isSafeInteger(amount)||amount<=0)fail(409,'Unsupported purchase currency or amount');
 await transaction(async db=>{
  await lock(db,user.id);
  const old=await one(db,'SELECT user_id,product_id FROM production_payment_orders WHERE provider=$1 AND receipt_id=$2',[provider,receipt]);
  if(old){if(old.user_id!==user.id||old.product_id!==product.id)fail(409,'Receipt unavailable');return}
  if(consumed||!nativeProviders(env)[provider]||!await hasVerifiedPurchaseAuthorization(db,user.id,clock(),provider))fail(403,'Live purchase authorization required');
  await recordVerifiedPurchase(db,{provider,receiptId:receipt,userId:user.id,productId:product.id,credits:product.points,currency:'MYR',amountMinor:amount},clock());
 });
 if(consume&&!consumed){try{await consume()}catch{return send(res,200,{settled:true,finished:false})}}
 return send(res,200,{settled:true,finished:true});
}
export function googleRefund(o,amount){
 if(o.state==='REFUNDED'||o.state==='CANCELED')return amount;
 if(o.state==='PROCESSED')return 0;
 if(o.state!=='PARTIALLY_REFUNDED'&&o.state!=='PENDING_REFUND')return null;
 let total=0;
 for(const e of o.orderHistory?.partialRefundEvents??[]){if(e.state==='PROCESSED_SUCCESSFULLY'){const n=moneyMinor(e.refundDetails?.total);if(n===null)return null;total+=n}}
 if(o.state==='PARTIALLY_REFUNDED'&&!total)return null;
 return total<=amount?total:null;
}
// Recheck all unsettled native orders before displaying/spending wallet credit; fail closed
// on provider outage. Bound work so large histories require independent reconciliation.
export async function reconcileNative({pool,one,transaction,user,env,clock,fail}){
 const {rows}=await pool.query("SELECT o.* FROM production_payment_orders o WHERE o.user_id=$1 AND o.provider IN ('apple','google') AND NOT EXISTS(SELECT 1 FROM production_payment_adjustments a WHERE a.provider=o.provider AND a.receipt_id=o.receipt_id AND (a.kind='dispute' OR a.cumulative_refund_minor>=o.amount_minor)) ORDER BY o.created DESC LIMIT 11",[user.id]);
 if(rows.length>10)fail(503,'Native wallet reconciliation required; contact support');
 let google;
 for(const r of rows){
  let amount=0;
  if(r.provider==='apple'){
   const t=await apple(env,r.receipt_id,clock,fail);
   if(!appleBound(t,r.receipt_id,user.id,r.product_id)||t.price/10!==r.amount_minor)fail(503,'Apple transaction reconciliation failed');
   if(t.revocationDate)amount=r.amount_minor;
  }else{
   if(!orderId.test(r.receipt_id))fail(503,'Google order reconciliation failed');
   google??=await googleHeaders(env,fail);
   const o=await json(googleBase+'/orders/'+encodeURIComponent(r.receipt_id),google,fail);
   if(o.orderId!==r.receipt_id||o.lineItems?.length!==1||o.lineItems[0].productId!==r.product_id)fail(503,'Google order reconciliation failed');
   amount=googleRefund(o,r.amount_minor);if(amount===null)fail(503,'Google refund reconciliation unavailable');
  }
  if(amount>0)await transaction(async db=>{await lock(db,user.id);await recordVerifiedAdjustment(db,{provider:r.provider,receiptId:r.receipt_id,eventId:'reconcile:'+createHash('sha256').update(r.receipt_id+':'+amount).digest('hex'),kind:'refund',cumulativeRefundMinor:amount},clock())});
 }
}
