import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeVerifiedPurchase,retainedCredits,recordVerifiedPurchase,recordVerifiedAdjustment,hasVerifiedPurchaseAuthorization} from '../src/production-settlement.mjs';
const p={provider:'stripe',receiptId:'pi_fixture',userId:'11111111-1111-4111-8111-111111111111',productId:'points_100',credits:100,currency:'MYR',amountMinor:1000};
const adj=(eventId,amount,kind='refund')=>({provider:p.provider,receiptId:p.receiptId,eventId,kind,cumulativeRefundMinor:amount});
test('production credits require server-owned package and exact Stripe amount',()=>{
 assert.deepEqual(normalizeVerifiedPurchase(p),p);
 for(const patch of [{provider:'unknown'},{currency:'USD'},{amountMinor:999},{credits:200},{userId:'bad'},{receiptId:''}])assert.throws(()=>normalizeVerifiedPurchase({...p,...patch}),/Invalid/);
});
test('cumulative partial refunds, duplicate and out-of-order events never over-credit',()=>{
 assert.equal(retainedCredits(p,[]),100);
 assert.equal(retainedCredits(p,[adj('1',1)]),99);
 assert.equal(retainedCredits(p,[adj('2',250),adj('1',100),adj('2',250)]),75);
 assert.equal(retainedCredits(p,[adj('3',1000)]),0);
 assert.equal(retainedCredits(p,[adj('4',0,'dispute')]),0);
 assert.throws(()=>retainedCredits(p,[adj('5',1001)]),/Invalid/);
 assert.throws(()=>retainedCredits(p,[{...adj('6',10),receiptId:'other'}]),/Invalid/);
});
function fakeDB(){
 const orders=[],adjustments=[];
 return {orders,adjustments,async query(sql,args){
  if(sql.startsWith('SELECT pg_advisory'))return {rows:[]};
  if(sql.startsWith('SELECT * FROM production_payment_orders'))return {rows:orders.filter(r=>r.provider===args[0]&&r.receipt_id===args[1])};
  if(sql.startsWith('SELECT provider,receipt_id'))return {rows:adjustments.filter(r=>r.provider===args[0]&&r.receipt_id===args[1]).map(r=>({provider:r.provider,receiptId:r.receipt_id,eventId:r.event_id,kind:r.kind,cumulativeRefundMinor:r.cumulative_refund_minor}))};
  if(sql.startsWith('INSERT INTO production_payment_orders')){const [id,user_id,product_id,provider,credits,currency,amount_minor,receipt_id,created]=args;orders.push({id,user_id,product_id,provider,credits,currency,amount_minor,receipt_id,created});return {rowCount:1}}
  if(sql.startsWith('INSERT INTO production_payment_adjustments')){const [provider,event_id,receipt_id,kind,cumulative_refund_minor,created]=args;if(adjustments.some(r=>r.provider===provider&&r.event_id===event_id))return {rowCount:0};adjustments.push({provider,event_id,receipt_id,kind,cumulative_refund_minor,created});return {rowCount:1}}
  if(sql.startsWith('SELECT receipt_id,kind'))return {rows:adjustments.filter(r=>r.provider===args[0]&&r.event_id===args[1])};
  if(sql.startsWith('SELECT EXISTS'))return {rows:[{allowed:false}]};
  throw Error('Unexpected SQL');
 }};
}
test('refund before settlement, receipt replay, event replay and account binding',async()=>{
 const db=fakeDB();
 assert.deepEqual(await recordVerifiedAdjustment(db,adj('early',300)),{duplicate:false,retainedCredits:null});
 const first=await recordVerifiedPurchase(db,p);
 assert.equal(first.retainedCredits,70);
 assert.deepEqual(await recordVerifiedPurchase(db,p),{...first,duplicate:true});
 assert.equal(db.orders.length,1);
 await assert.rejects(recordVerifiedPurchase(db,{...p,userId:'22222222-2222-2222-2222-222222222222'}),/receipt conflict/);
 assert.equal((await recordVerifiedAdjustment(db,adj('early',300))).duplicate,true);
 await assert.rejects(recordVerifiedAdjustment(db,adj('early',400)),/event conflict/);
 assert.equal((await recordVerifiedAdjustment(db,adj('full',1000))).retainedCredits,0);
 assert.equal(await hasVerifiedPurchaseAuthorization(db,p.userId),false);
});
