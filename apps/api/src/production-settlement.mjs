// Production settlement primitives. No network or checkout initiation.
 // Only call recordVerifiedPurchase with a server-verified provider receipt.
 // Callers must run these operations within a database transaction.
import {randomUUID} from 'node:crypto';

const providerNames=new Set(['stripe','google','apple']);
const reference=v=>typeof v==='string'&&/^[A-Za-z0-9_.:-]{1,256}$/.test(v);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const validMoney=v=>Number.isSafeInteger(v)&&v>0&&v<=2147483647;
const invalid=()=>{throw Error('Invalid verified payment data')};

export function normalizeVerifiedPurchase(p){
 if(!p||!providerNames.has(p.provider)||!reference(p.receiptId)||!uuid(p.userId)||!Number.isInteger(p.credits)||p.credits<100||p.credits>1000||p.credits%100||p.productId!=='points_'+p.credits||!validMoney(p.amountMinor)||typeof p.currency!=='string'||!/^[A-Z]{3}$/.test(p.currency))invalid();
 if(p.provider==='stripe'&&(p.currency!=='MYR'||p.amountMinor!==p.credits*10))invalid();
 return {provider:p.provider,receiptId:p.receiptId,userId:p.userId,productId:p.productId,credits:p.credits,currency:p.currency,amountMinor:p.amountMinor};
}

export function normalizedAdjustment(a){
 if(!a||!providerNames.has(a.provider)||!reference(a.receiptId)||!reference(a.eventId)||!['refund','dispute'].includes(a.kind)||!Number.isSafeInteger(a.cumulativeRefundMinor)||a.cumulativeRefundMinor<0||a.cumulativeRefundMinor>2147483647||(a.kind==='refund'&&a.cumulativeRefundMinor===0))invalid();
 return {provider:a.provider,receiptId:a.receiptId,eventId:a.eventId,kind:a.kind,cumulativeRefundMinor:a.cumulativeRefundMinor};
}

// Out-of-order cumulative refund notifications cannot double-reverse credits.
 // Open disputes conservatively freeze the full order. Restoration needs review.
export function retainedCredits(p,adjustments){
 const order=normalizeVerifiedPurchase(p);
 let maxRefund=0,disputed=false;
 for(const input of adjustments){
  const a=normalizedAdjustment(input);
  if(a.provider!==order.provider||a.receiptId!==order.receiptId)invalid();
  if(a.cumulativeRefundMinor>order.amountMinor)invalid();
  maxRefund=Math.max(maxRefund,a.cumulativeRefundMinor);
  disputed ||= a.kind==='dispute';
 }
 if(disputed)return 0;
 return order.credits-Math.ceil(order.credits*maxRefund/order.amountMinor);
}

const lock=async(db,provider,receipt)=>db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['live-payment:'+provider+':'+receipt]);
const readOrder=async(db,provider,receipt)=>(await db.query('SELECT * FROM production_payment_orders WHERE provider=$1 AND receipt_id=$2',[provider,receipt])).rows[0];
const asPurchase=r=>({provider:r.provider,receiptId:r.receipt_id,userId:r.user_id,productId:r.product_id,credits:r.credits,currency:r.currency,amountMinor:r.amount_minor});
const readAdjustments=async(db,provider,receipt)=>(await db.query('SELECT provider,receipt_id AS "receiptId",event_id AS "eventId",kind,cumulative_refund_minor AS "cumulativeRefundMinor" FROM production_payment_adjustments WHERE provider=$1 AND receipt_id=$2',[provider,receipt])).rows;

export async function recordVerifiedPurchase(db,input,now=Date.now()){
 const p=normalizeVerifiedPurchase(input);
 await lock(db,p.provider,p.receiptId);
 const old=await readOrder(db,p.provider,p.receiptId);
 if(old){
  const existing=asPurchase(old);
  if(Object.keys(p).some(k=>existing[k]!==p[k]))throw Error('Production receipt conflict');
  return {orderId:old.id,duplicate:true,retainedCredits:retainedCredits(p,await readAdjustments(db,p.provider,p.receiptId))};
 }
 // Reconcile even if a refund notification arrived before the paid event.
 const retained=retainedCredits(p,await readAdjustments(db,p.provider,p.receiptId));
 const id=randomUUID();
 await db.query('INSERT INTO production_payment_orders(id,user_id,product_id,provider,credits,currency,amount_minor,receipt_id,created) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[id,p.userId,p.productId,p.provider,p.credits,p.currency,p.amountMinor,p.receiptId,now]);
 return {orderId:id,duplicate:false,retainedCredits:retained};
}

export async function recordVerifiedAdjustment(db,input,now=Date.now()){
 const a=normalizedAdjustment(input);
 await lock(db,a.provider,a.receiptId);
 const old=await readOrder(db,a.provider,a.receiptId);
 if(old)retainedCredits(asPurchase(old),[a]);
 const inserted=await db.query('INSERT INTO production_payment_adjustments(provider,event_id,receipt_id,kind,cumulative_refund_minor,created) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(provider,event_id) DO NOTHING',[a.provider,a.eventId,a.receiptId,a.kind,a.cumulativeRefundMinor,now]);
 if(!inserted.rowCount){
  const row=(await db.query('SELECT receipt_id,kind,cumulative_refund_minor FROM production_payment_adjustments WHERE provider=$1 AND event_id=$2',[a.provider,a.eventId])).rows[0];
  if(!row||row.receipt_id!==a.receiptId||row.kind!==a.kind||row.cumulative_refund_minor!==a.cumulativeRefundMinor)throw Error('Production event conflict');
 }
 return {duplicate:!inserted.rowCount,retainedCredits:old?retainedCredits(asPurchase(old),await readAdjustments(db,a.provider,a.receiptId)):null};
}

// Native stores authorize their own buyers (including family purchase approvals).
// Web checkout still requires adult or independently verified operator authorization.
export async function hasVerifiedPurchaseAuthorization(db,userId,now=Date.now(),provider='stripe'){
 if(!uuid(userId)||!['stripe','apple','google'].includes(provider))return false;
 const nativeStore=provider==='apple'||provider==='google';
 const result=await db.query('SELECT EXISTS(SELECT 1 FROM users u WHERE u.id=$1 AND (EXISTS(SELECT 1 FROM production_payment_authorizations a WHERE a.user_id=u.id AND a.verified_at<=$2 AND a.expires_at>$2 AND a.revoked_at IS NULL) OR (($3::boolean OR u.nric_adult_confirmed) AND NOT EXISTS(SELECT 1 FROM production_payment_authorizations a WHERE a.user_id=u.id AND (a.revoked_at IS NOT NULL OR a.expires_at<=$2))))) AS allowed',[userId,now,nativeStore]);
 return result.rows[0]?.allowed===true;
}
