import {createHash,createHmac,timingSafeEqual,randomUUID,createPrivateKey,sign} from 'node:crypto';
import {productionRoute,productionWebhook} from './production-stripe.mjs';
import {GoogleAuth} from 'google-auth-library';
import {googleServiceAccount} from './google-service-account.mjs';
const root='/v1/auth/payments',bundle='com.schoolday.aidilazhar';
export const packages=Array.from({length:10},(_,i)=>({id:'points_'+(i+1)*100,points:(i+1)*100,amountSen:(i+1)*1000}));
const pack=id=>packages.find(p=>p.id===id);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hash=v=>createHash('sha256').update(v).digest('hex');
const stripeEnabled=env=>env.SCHOOLDAY_PAYMENTS_MODE==='sandbox'&&/^sk_test_/.test(env.STRIPE_SECRET_KEY||'')&&/^whsec_/.test(env.STRIPE_WEBHOOK_SECRET||'');
function googleBillingCredentials(env){
 const account=googleServiceAccount(env.SCHOOLDAY_GOOGLE_BILLING_B64,env.SCHOOLDAY_GOOGLE_BILLING_SERVICE_ACCOUNT_JSON);
 if(!account)return null;
 try{
  return createPrivateKey(account.private_key).asymmetricKeyType==='rsa'?account:null;
 }catch{return null}
}
function paymentSettings(env){
 const enabled=env.SCHOOLDAY_PAYMENTS_MODE==='sandbox';
 const googleCredentials=enabled?googleBillingCredentials(env):null;
 const providers={
  stripe:stripeEnabled(env),
  google:!!googleCredentials,
  apple:enabled&&!!(env.SCHOOLDAY_APPLE_IAP_KEY_PEM&&env.SCHOOLDAY_APPLE_IAP_KEY_ID&&env.SCHOOLDAY_APPLE_IAP_ISSUER_ID)
 };
 return {providers,googleCredentials};
}
export function config(env=process.env){
 return paymentSettings(env).providers;
}
const approved=(user,env)=>new Set((env.SCHOOLDAY_PARENT_TEST_EMAILS||'').split(',').map(e=>e.trim().toLowerCase()).filter(Boolean)).has(user.email.toLowerCase());
export function stripeEvent(raw,signature,secret,now,live=false){
 if(typeof signature!=='string'||signature.length>4096||!secret)return null;
 const parts=signature.split(',').map(x=>x.split('='));
 const t=parts.filter(x=>x[0]==='t');
 if(t.length!==1||!/^\d+$/.test(t[0][1])||Math.abs(Math.floor(now/1000)-Number(t[0][1]))>300)return null;
 const expected=createHmac('sha256',secret).update(t[0][1]+'.').update(raw).digest();
 if(!parts.some(([k,v])=>k==='v1'&&/^[a-f0-9]{64}$/.test(v||'')&&timingSafeEqual(expected,Buffer.from(v,'hex'))))return null;
 try{const e=JSON.parse(raw.toString('utf8'));return e.livemode===live&&e.data?.object?e:null}catch{return null}
}
async function providerJSON(url,init,fail){
 let r;try{r=await fetch(url,{...init,signal:AbortSignal.timeout(10000),redirect:'error'})}catch{fail(503,'Payment provider unavailable')}
 if(!r.ok)fail(r.status===404?404:503,'Payment verification unavailable');
 try{return await r.json()}catch{fail(503,'Invalid provider response')}
}
async function reverse(db,one,receipt,now){
 await db.query('INSERT INTO sandbox_payment_reversals(receipt_id,created) VALUES($1,$2) ON CONFLICT DO NOTHING',[receipt,now]);
 const order=await one(db,'SELECT * FROM sandbox_payment_orders WHERE receipt_id=$1 FOR UPDATE',[receipt]);
 if(order?.status==='paid'){
  await db.query("INSERT INTO sandbox_payment_ledger(order_id,kind,delta,created) VALUES($1,'reversal',$2,$3) ON CONFLICT DO NOTHING",[order.id,-order.credits,now]);
  await db.query("UPDATE sandbox_payment_orders SET status='reversed' WHERE id=$1",[order.id]);
 }
}
async function credit(db,one,order,receipt,now,fail){
 if(order.status!=='pending'){if(order.receipt_id!==receipt)fail(409,'Receipt conflict');return}
 await db.query("UPDATE sandbox_payment_orders SET receipt_id=$2,status='paid' WHERE id=$1",[order.id,receipt]);
 await db.query("INSERT INTO sandbox_payment_ledger(order_id,kind,delta,created) VALUES($1,'credit',$2,$3) ON CONFLICT DO NOTHING",[order.id,order.credits,now]);
 if(await one(db,'SELECT receipt_id FROM sandbox_payment_reversals WHERE receipt_id=$1',[receipt]))await reverse(db,one,receipt,now);
}
const lockReceipt=(db,receipt)=>db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[receipt]);
export async function paymentWebhook({req,res,pool,one,transaction,send,fail,clock,env=process.env}){
 if(env.SCHOOLDAY_PAYMENTS_MODE==='production')return productionWebhook({req,res,pool,one,transaction,send,fail,clock,env,stripeEvent});
 if(req.method!=='POST')fail(405,'Method not allowed');
 if(!stripeEnabled(env))fail(503,'Sandbox Stripe disabled');
 let length=0;const chunks=[];for await(const chunk of req){length+=chunk.length;if(length>262144)fail(413,'Event too large');chunks.push(chunk)}
 const event=stripeEvent(Buffer.concat(chunks),req.headers['stripe-signature'],env.STRIPE_WEBHOOK_SECRET,clock());
 if(!event)fail(400,'Invalid test event signature');
 const o=event.data.object;
 if(['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)&&o.payment_status==='paid'){
  if(typeof o.payment_intent!=='string'||!/^pi_[A-Za-z0-9_]+$/.test(o.payment_intent)||typeof o.metadata?.order_id!=='string'||!uuid.test(o.metadata.order_id))fail(400,'Invalid paid event');
  const receipt='stripe:'+o.payment_intent;
  await transaction(async db=>{
   await lockReceipt(db,receipt);
   const r=await one(db,'SELECT * FROM sandbox_payment_orders WHERE id=$1 FOR UPDATE',[o.metadata.order_id]);
   if(!r||r.provider!=='stripe'||r.checkout_id!==o.id||o.mode!=='payment'||o.currency!=='myr'||o.amount_total!==r.amount_sen||o.livemode!==false)fail(409,'Checkout verification failed');
   await credit(db,one,r,receipt,clock(),fail);
  });
 }else if(['charge.refunded','charge.dispute.created'].includes(event.type)){
  if(typeof o.payment_intent!=='string'||!/^pi_[A-Za-z0-9_]+$/.test(o.payment_intent))fail(400,'Invalid refund event');
  const receipt='stripe:'+o.payment_intent;
  await transaction(async db=>{await lockReceipt(db,receipt);await reverse(db,one,receipt,clock())});
 }
 return send(res,200,{ok:true});
}
export function googleValid(p,owner,product){
 return p?.purchaseType===0&&p.purchaseState===0&&p.obfuscatedExternalAccountId===owner&&(p.productId===undefined||p.productId===product)&&(p.quantity===undefined||p.quantity===1);
}
export function appleValid(p,owner,product,tx){
 return p?.environment==='Sandbox'&&p.bundleId===bundle&&p.productId===product&&p.transactionId===tx&&p.appAccountToken?.toLowerCase()===owner&&p.type==='Consumable'&&(p.quantity===undefined||p.quantity===1)&&!p.revocationDate;
}
function appleJWT(env,now){
 const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const data=enc({alg:'ES256',kid:env.SCHOOLDAY_APPLE_IAP_KEY_ID,typ:'JWT'})+'.'+enc({iss:env.SCHOOLDAY_APPLE_IAP_ISSUER_ID,iat:Math.floor(now/1000),exp:Math.floor(now/1000)+300,aud:'appstoreconnect-v1',bid:bundle});
 return data+'.'+sign('sha256',Buffer.from(data),{key:createPrivateKey(env.SCHOOLDAY_APPLE_IAP_KEY_PEM.replace(/\\n/g,'\n')),dsaEncoding:'ieee-p1363'}).toString('base64url');
}
export async function paymentRoute({path,req,res,user,pool,one,body,transaction,rate,send,fail,clock,env=process.env}){
 if(env.SCHOOLDAY_PAYMENTS_MODE==='production')return productionRoute({path,req,res,user,pool,one,body,transaction,rate,send,fail,clock,env,packages});
 const ready=await one(pool,"SELECT to_regclass('sandbox_payment_orders') IS NOT NULL AS ready",[]);
 if(!ready?.ready)fail(503,'Payment module requires migration 012');
 const allowed=approved(user,env),id=user.id;
 const {providers,googleCredentials}=paymentSettings(env);
 if(path===root&&req.method==='GET'){
  await rate('payments:read:'+id,120);
  const {rows}=await pool.query('SELECT id,product_id,credits,amount_sen,provider,status,created FROM sandbox_payment_orders WHERE user_id=$1 ORDER BY created DESC,id LIMIT 100',[id]);
  const b=await one(pool,'SELECT COALESCE(sum(l.delta),0) AS balance FROM sandbox_payment_ledger l JOIN sandbox_payment_orders o ON o.id=l.order_id WHERE o.user_id=$1',[id]);
  return send(res,200,{mode:'sandbox',balance:Number(b.balance),accountId:id,providers:Object.fromEntries(Object.entries(providers).map(([k,v])=>[k,allowed&&v])),packages,orders:rows.map(r=>({id:r.id,productId:r.product_id,credits:r.credits,amountSen:r.amount_sen,provider:r.provider,status:r.status,created:Number(r.created)}))});
 }
 if(req.method!=='POST')fail(404,'Payment action unavailable');
 if(!allowed)fail(403,'Only independently approved parent testers may purchase');
 await rate('payments:write:'+id,30);
 const b=await body(req),p=pack(b.productId);if(!p)fail(400,'Invalid product');
 if(path===root+'/stripe/checkout'){
  if(!providers.stripe)fail(503,'Sandbox Stripe disabled');
  if(typeof b.orderId!=='string'||!uuid.test(b.orderId))fail(400,'Invalid order reference');
  const order=await transaction(async db=>{
   await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[id]);
   await db.query("INSERT INTO sandbox_payment_orders(id,user_id,product_id,credits,amount_sen,provider,status,created) VALUES($1,$2,$3,$4,$5,'stripe','pending',$6) ON CONFLICT(id) DO NOTHING",[b.orderId,id,p.id,p.points,p.amountSen,clock()]);
   const r=await one(db,'SELECT * FROM sandbox_payment_orders WHERE id=$1',[b.orderId]);
   if(!r||r.user_id!==id||r.product_id!==p.id||r.provider!=='stripe'||r.status!=='pending'||clock()-Number(r.created)>3600000)fail(409,'Order unavailable');
   return r;
  });
  const params=new URLSearchParams({mode:'payment',success_url:'https://app.schoolday.my/?payment=returned',cancel_url:'https://app.schoolday.my/?payment=cancelled','payment_method_types[0]':'card','payment_method_types[1]':'fpx','line_items[0][price_data][currency]':'myr','line_items[0][price_data][unit_amount]':String(p.amountSen),'line_items[0][price_data][product_data][name]':'Schoolday '+p.points+' sandbox credits','line_items[0][quantity]':'1','metadata[order_id]':order.id,'payment_intent_data[metadata][order_id]':order.id});
  const s=await providerJSON('https://api.stripe.com/v1/checkout/sessions',{method:'POST',headers:{Authorization:'Bearer '+env.STRIPE_SECRET_KEY,'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':order.id},body:params},fail);
  let u;try{u=new URL(s.url)}catch{fail(503,'Invalid checkout response')}
  if(u.protocol!=='https:'||u.hostname!=='checkout.stripe.com'||u.username||u.password||u.port||!/^cs_test_/.test(s.id)||s.livemode!==false)fail(503,'Invalid checkout response');
  const result=await pool.query("UPDATE sandbox_payment_orders SET checkout_id=$2 WHERE id=$1 AND user_id=$3 AND status='pending' AND (checkout_id IS NULL OR checkout_id=$2)",[order.id,s.id,id]);
  if(!result.rowCount)fail(409,'Order unavailable');
  return send(res,200,{url:u.href,orderId:order.id});
 }
 let receipt,consume=null,alreadyConsumed=false;
 if(path===root+'/google/verify'){
  if(!providers.google)fail(503,'Sandbox Google disabled');
  if(typeof b.token!=='string'||!/^[A-Za-z0-9_.~:/+=-]{10,4096}$/.test(b.token))fail(400,'Invalid purchase token');
  const auth=new GoogleAuth({credentials:googleCredentials,scopes:['https://www.googleapis.com/auth/androidpublisher']});
  const access=await auth.getAccessToken();
  const url='https://androidpublisher.googleapis.com/androidpublisher/v3/applications/'+bundle+'/purchases/products/'+encodeURIComponent(p.id)+'/tokens/'+encodeURIComponent(b.token);
  const data=await providerJSON(url,{headers:{Authorization:'Bearer '+access}},fail);
  if(!googleValid(data,id,p.id))fail(409,'Not an account-bound completed Google license-test purchase');
  receipt='google:'+hash(b.token);alreadyConsumed=data.consumptionState===1;
  consume=async()=>{const r=await fetch(url+':consume',{method:'POST',headers:{Authorization:'Bearer '+access},signal:AbortSignal.timeout(10000),redirect:'error'});if(!r.ok)throw Error('Consumption pending')};
 }else if(path===root+'/apple/verify'){
  if(!providers.apple)fail(503,'Sandbox Apple disabled');
  if(typeof b.transactionId!=='string'||!/^\d{1,30}$/.test(b.transactionId))fail(400,'Invalid transaction');
  // Only trust transaction information returned by Apple's authenticated HTTPS API,
  // never a JWS sent by the client. Production and unsolicited JWS are not accepted.
  const data=await providerJSON('https://api.storekit-sandbox.apple.com/inApps/v1/transactions/'+b.transactionId,{headers:{Authorization:'Bearer '+appleJWT(env,clock())}},fail);
  let t;try{t=JSON.parse(Buffer.from(data.signedTransactionInfo.split('.')[1],'base64url').toString('utf8'))}catch{fail(503,'Invalid Apple response')}
  if(!appleValid(t,id,p.id,b.transactionId))fail(409,'Not an account-bound completed Apple sandbox purchase');
  receipt='apple:'+b.transactionId;
 }else fail(404,'Payment action unavailable');
 const provider=receipt.split(':')[0];
 await transaction(async db=>{
  await lockReceipt(db,receipt);
  let r=await one(db,'SELECT * FROM sandbox_payment_orders WHERE receipt_id=$1 FOR UPDATE',[receipt]);
  if(r){if(r.user_id!==id||r.product_id!==p.id||r.provider!==provider||r.status!=='paid')fail(409,'Receipt unavailable');return}
  if(alreadyConsumed)fail(409,'Purchase consumed without a matching settlement');
  const oid=randomUUID();
  r=await one(db,"INSERT INTO sandbox_payment_orders(id,user_id,product_id,credits,amount_sen,provider,receipt_id,status,created) VALUES($1,$2,$3,$4,$5,$6,$7,'pending',$8) RETURNING *",[oid,id,p.id,p.points,p.amountSen,provider,receipt,clock()]);
  await credit(db,one,r,receipt,clock(),fail);
 });
 if(consume&&!alreadyConsumed){try{await consume()}catch{return send(res,200,{settled:true,finished:false})}}
 return send(res,200,{settled:true,finished:true});
}
