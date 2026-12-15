import {nativeProviders,nativeVerify,reconcileNative} from './production-native.mjs';
import {recordVerifiedPurchase,recordVerifiedAdjustment,hasVerifiedPurchaseAuthorization} from './production-settlement.mjs';

const root='/v1/auth/payments';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const pi=/^pi_[A-Za-z0-9_]+$/;
const cs=/^cs_live_[A-Za-z0-9_]+$/;
const stripeSecret=env=>/^(sk|rk)_live_[A-Za-z0-9]+$/.test(env.STRIPE_SECRET_KEY||'')&&/^whsec_[A-Za-z0-9]+$/.test(env.STRIPE_WEBHOOK_SECRET||'');
export const productionStripeEnabled=env=>env.SCHOOLDAY_PAYMENTS_MODE==='production'&&env.SCHOOLDAY_STRIPE_LIVE_CHECKOUT==='true'&&stripeSecret(env);
const ready=async(one,pool)=>Boolean((await one(pool,"SELECT to_regclass('production_checkout_intents') IS NOT NULL AND to_regclass('production_wallet_spends') IS NOT NULL AND to_regclass('production_payment_orders') IS NOT NULL AND to_regclass('production_payment_authorizations') IS NOT NULL AND to_regclass('production_payment_adjustments') IS NOT NULL AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='nric_adult_confirmed') AS ready",[]))?.ready);
const userLock=(db,id)=>db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['live-wallet:'+id]);
const retainedSQL="CASE WHEN COALESCE(a.disputed,false) THEN 0 ELSE GREATEST(0,o.credits-CEIL(o.credits::numeric*LEAST(o.amount_minor,COALESCE(a.refunded,0))/o.amount_minor)) END";
async function wallet(db,one,id){
 const rows=(await db.query("SELECT o.id,o.product_id,o.credits,o.amount_minor,o.provider,o.created,"+retainedSQL+" AS retained FROM production_payment_orders o LEFT JOIN LATERAL (SELECT max(cumulative_refund_minor) AS refunded,bool_or(kind='dispute') AS disputed FROM production_payment_adjustments WHERE provider=o.provider AND receipt_id=o.receipt_id) a ON true WHERE o.user_id=$1 ORDER BY o.created DESC,o.id LIMIT 100",[id])).rows;
 const total=await one(db,"SELECT COALESCE(sum("+retainedSQL+"),0) AS total FROM production_payment_orders o LEFT JOIN LATERAL (SELECT max(cumulative_refund_minor) AS refunded,bool_or(kind='dispute') AS disputed FROM production_payment_adjustments WHERE provider=o.provider AND receipt_id=o.receipt_id) a ON true WHERE o.user_id=$1",[id]);
 const spend=await one(db,"SELECT COALESCE(sum(credits),0) AS spent,COALESCE(bool_or(feature='profile_theme'),false) AS theme FROM production_wallet_spends WHERE user_id=$1",[id]);
 const balance=Number(total.total)-Number(spend.spent);
 return {balance,themeUnlocked:spend.theme===true&&balance>=0,themePurchased:spend.theme===true,orders:rows.map(r=>({id:r.id,productId:r.product_id,credits:r.credits,amountSen:r.amount_minor,provider:r.provider,status:Number(r.retained)===r.credits?'paid':Number(r.retained)===0?'reversed':'partially_refunded',created:Number(r.created)}))};
}
async function stripeRequest(env,path,init,fail){
 let r;try{r=await fetch('https://api.stripe.com/v1/'+path,{...init,headers:{...init.headers,Authorization:'Bearer '+env.STRIPE_SECRET_KEY},signal:AbortSignal.timeout(10000),redirect:'error'})}catch{fail(503,'Stripe unavailable')}
 if(!r.ok)fail(503,'Stripe request failed');
 try{return await r.json()}catch{fail(503,'Invalid Stripe response')}
}
export function validLiveCheckout(o,intent){
 return !!intent&&o?.livemode===true&&o.mode==='payment'&&o.payment_status==='paid'&&o.currency==='myr'&&o.amount_total===intent.amount_minor&&cs.test(o.id||'')&&o.id===intent.checkout_id&&pi.test(o.payment_intent||'')&&o.metadata?.schoolday_order===intent.id;
}
export async function productionRoute({path,req,res,user,pool,one,body,transaction,rate,send,fail,clock,env,packages}){
 if(!await ready(one,pool))fail(503,'Production wallet requires approved payment and age eligibility migrations');
 const id=user.id;
 if(path===root&&req.method==='GET'){
  await rate('production-wallet:read:'+id,120);
  const now=clock();
  const authorized=await hasVerifiedPurchaseAuthorization(pool,id,now);
  const nativeAuthorized=await hasVerifiedPurchaseAuthorization(pool,id,now,'apple');
  await reconcileNative({pool,one,transaction,user,env,clock,fail});
  const native=nativeProviders(env);
  // Report per-provider eligibility without exposing identity details.
  const purchaseStatus={authorized:nativeAuthorized,stripeAuthorized:authorized,apple:!nativeAuthorized?'authorization_required':env.SCHOOLDAY_APPLE_LIVE_CHECKOUT!=='true'?'checkout_disabled':!native.apple?'configuration_required':'ready'};
  return send(res,200,{mode:'production',accountId:id,providers:{stripe:authorized&&productionStripeEnabled(env),google:nativeAuthorized&&native.google,apple:nativeAuthorized&&native.apple},purchaseStatus,packages,...await wallet(pool,one,id)});
 }
 if(req.method!=='POST')fail(404,'Payment action unavailable');
 await rate('production-wallet:write:'+id,30);
 const b=await body(req);
 if(path===root+'/google/verify'||path===root+'/apple/verify')return nativeVerify({path,b,user,pool,one,transaction,send,res,fail,clock,env,packages});
 if(path===root+'/theme/unlock'){
  await reconcileNative({pool,one,transaction,user,env,clock,fail});
  return send(res,200,await transaction(async db=>{
   await userLock(db,id);
   const w=await wallet(db,one,id);
   if(!w.themePurchased){
    if(w.balance<10)fail(409,'Ten purchased points are required');
    await db.query("INSERT INTO production_wallet_spends(user_id,feature,credits,created) VALUES($1,'profile_theme',10,$2) ON CONFLICT DO NOTHING",[id,clock()]);
   }
   return wallet(db,one,id);
  }));
 }
 if(path!==root+'/stripe/checkout')fail(404,'Production provider unavailable');
 if(!productionStripeEnabled(env))fail(503,'Live checkout not enabled');
 if(!await hasVerifiedPurchaseAuthorization(pool,id,clock()))fail(403,'Adult or independently verified purchase authorization required');
 const p=packages.find(x=>x.id===b.productId);
 if(!p||typeof b.orderId!=='string'||!uuid.test(b.orderId)||b.confirmRealPayment!==true)fail(400,'Confirm the real payment and valid package');
 const intent=await transaction(async db=>{
  await userLock(db,id);
  if(!await hasVerifiedPurchaseAuthorization(db,id,clock()))fail(403,'Adult or independently verified purchase authorization required');
  await db.query('INSERT INTO production_checkout_intents(id,user_id,product_id,amount_minor,created) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[b.orderId,id,p.id,p.amountSen,clock()]);
  const i=await one(db,'SELECT * FROM production_checkout_intents WHERE id=$1',[b.orderId]);
  if(!i||i.user_id!==id||i.product_id!==p.id||clock()-Number(i.created)>1800000)fail(409,'Checkout expired or unavailable');
  return i;
 });
 const params=new URLSearchParams({mode:'payment',success_url:'https://app.schoolday.my/?payment=returned',cancel_url:'https://app.schoolday.my/?payment=cancelled','payment_method_types[0]':'card','payment_method_types[1]':'fpx','line_items[0][price_data][currency]':'myr','line_items[0][price_data][unit_amount]':String(p.amountSen),'line_items[0][price_data][product_data][name]':'Schoolday '+p.points+' purchased points','line_items[0][quantity]':'1','metadata[schoolday_order]':intent.id,'payment_intent_data[metadata][schoolday_order]':intent.id});
 const s=await stripeRequest(env,'checkout/sessions',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':'schoolday-live-'+intent.id},body:params},fail);
 let u;try{u=new URL(s.url)}catch{fail(503,'Invalid checkout URL')}
 if(s.livemode!==true||!cs.test(s.id||'')||s.mode!=='payment'||s.currency!=='myr'||s.amount_total!==intent.amount_minor||s.metadata?.schoolday_order!==intent.id||u.protocol!=='https:'||u.hostname!=='checkout.stripe.com'||u.username||u.password||u.port)fail(503,'Invalid live checkout response');
 const saved=await pool.query('UPDATE production_checkout_intents SET checkout_id=$2 WHERE id=$1 AND user_id=$3 AND (checkout_id IS NULL OR checkout_id=$2)',[intent.id,s.id,id]);
 if(!saved.rowCount)fail(409,'Checkout unavailable');
 return send(res,200,{url:u.href,orderId:intent.id});
}
export async function productionWebhook({req,res,pool,one,transaction,send,fail,clock,env,stripeEvent}){
 if(req.method!=='POST')fail(405,'Method not allowed');
 // Continue settling already-created sessions even when new checkout is paused.
 if(!stripeSecret(env))fail(503,'Live webhook configuration unavailable');
 if(!await ready(one,pool))fail(503,'Production wallet migration required');
 let length=0;const chunks=[];for await(const chunk of req){length+=chunk.length;if(length>262144)fail(413,'Event too large');chunks.push(chunk)}
 const e=stripeEvent(Buffer.concat(chunks),req.headers['stripe-signature'],env.STRIPE_WEBHOOK_SECRET,clock(),true);
 if(!e)fail(400,'Invalid live event signature');
 const o=e.data.object;
 if(['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(e.type)&&o.payment_status==='paid'){
  const id=o.metadata?.schoolday_order;
  if(typeof id!=='string'||!uuid.test(id))return send(res,200,{ok:true});
  await transaction(async db=>{
   const i=await one(db,'SELECT * FROM production_checkout_intents WHERE id=$1',[id]);
   if(!validLiveCheckout(o,i))fail(409,'Checkout verification failed');
   await userLock(db,i.user_id);
   await recordVerifiedPurchase(db,{provider:'stripe',receiptId:o.payment_intent,userId:i.user_id,productId:i.product_id,credits:i.amount_minor/10,currency:'MYR',amountMinor:i.amount_minor},clock());
  });
 }else if(['charge.refunded','charge.dispute.created'].includes(e.type)){
  if(o.livemode!==true||!pi.test(o.payment_intent||'')||typeof e.id!=='string'||!/^evt_[A-Za-z0-9_]+$/.test(e.id))fail(400,'Invalid refund event');
  if(e.type==='charge.refunded'&&o.currency!=='myr')return send(res,200,{ok:true});
  const known=await one(pool,"SELECT user_id FROM production_payment_orders WHERE provider='stripe' AND receipt_id=$1",[o.payment_intent]);
  if(!known){
   // Verify ownership using Stripe's payment-intent metadata for early refunds/disputes.
   const intent=await stripeRequest(env,'payment_intents/'+o.payment_intent,{method:'GET'},fail);
   if(intent.livemode!==true||intent.id!==o.payment_intent||!uuid.test(intent.metadata?.schoolday_order||''))return send(res,200,{ok:true});
   const pending=await one(pool,'SELECT user_id FROM production_checkout_intents WHERE id=$1',[intent.metadata.schoolday_order]);
   if(!pending)return send(res,200,{ok:true});
  }
  await transaction(async db=>{
   if(known)await userLock(db,known.user_id);
   await recordVerifiedAdjustment(db,{provider:'stripe',receiptId:o.payment_intent,eventId:e.id,kind:e.type==='charge.refunded'?'refund':'dispute',cumulativeRefundMinor:e.type==='charge.refunded'?o.amount_refunded:0},clock());
  });
 }
 return send(res,200,{ok:true});
}
