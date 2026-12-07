import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHmac} from 'node:crypto';
import {createWallet,catalog} from '../wallet.mjs';
const time=1700000000000;
const parent={id:'parent',email:'parent@example.invalid'},other={id:'other',email:'other@example.invalid'};
const secret='whsec_fixture';
test('catalog uses exact MYR pricing, only optional features and approved providers',()=>{
 assert.equal(catalog.packages.length,10);
 catalog.packages.forEach((p,i)=>{assert.equal(p.points,100*(i+1));assert.equal(p.amountSen,p.points*10)});
 assert.equal(catalog.actions.find(a=>a.id==='basic_game').points,0);
 assert.equal(catalog.rules.parentOnly,true);
 assert.equal(catalog.rules.cashOut,false);
 assert.equal(catalog.rules.purchasedPointsExpire,false);
 assert.deepEqual(catalog.providers.ios,['apple_storekit']);
});
test('Stripe test checkout, authenticated purchaser, signed settlement, duplicate and refund protection',async()=>{
 const db=new DatabaseSync(':memory:');
 db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); INSERT INTO users VALUES('parent'),('other');");
 let form,seq=0;
 const wallet=createWallet(db,{stripeKey:'sk_test_fixture',webhookSecret:secret,purchaserEmails:[parent.email],clock:()=>time,fetcher:async(url,init)=>{
  assert.equal(url,'https://api.stripe.com/v1/checkout/sessions');
  form=init.body;seq++;
  return {ok:true,json:async()=>({id:'cs_test_'+seq,url:'https://checkout.stripe.com/c/pay/test_'+seq})};
 }});
 function signed(type,object){const raw=Buffer.from(JSON.stringify({type,livemode:false,data:{object}}));const t=time/1000;const sig=createHmac('sha256',secret).update(t+'.').update(raw).digest('hex');return wallet.webhook(raw,'t='+t+',v1='+sig)}
 try{
  assert.equal(wallet.view(parent).balance,0);
  assert.equal(wallet.view(other).checkoutEnabled,false);
  await assert.rejects(wallet.checkout(other,'points_100'),{status:403});
  await assert.rejects(wallet.checkout(parent,'points_1100'),{status:400});
  const c=await wallet.checkout(parent,'points_100');
  assert.equal(form.get('line_items[0][price_data][unit_amount]'),'1000');
  assert.equal(form.get('metadata[order_id]'),c.orderId);
  assert.equal(wallet.view(parent).balance,0);
  const p={id:'cs_test_1',metadata:{order_id:c.orderId},mode:'payment',currency:'myr',amount_total:1000,payment_intent:'pi_test1',payment_status:'paid'};
  assert.throws(()=>wallet.webhook(Buffer.from('{}'),'t='+time/1000+',v1='+'0'.repeat(64)),{status:400});
  signed('checkout.session.completed',{...p,payment_status:'unpaid'});
  assert.equal(wallet.view(parent).balance,0);
  assert.throws(()=>signed('checkout.session.completed',{...p,amount_total:100}),{status:409});
  signed('checkout.session.async_payment_succeeded',p);
  signed('checkout.session.completed',p);
  assert.equal(wallet.view(parent).balance,100);
  assert.equal(wallet.view(other).balance,0);
  signed('charge.refunded',{payment_intent:'pi_test1'});
  signed('charge.dispute.created',{payment_intent:'pi_test1'});
  signed('checkout.session.completed',p);
  assert.equal(wallet.view(parent).balance,0);
  assert.equal(wallet.view(parent).history.length,2);
  const second=await wallet.checkout(parent,'points_1000');
  signed('charge.refunded',{payment_intent:'pi_test2'});
  signed('checkout.session.completed',{...p,id:'cs_test_2',metadata:{order_id:second.orderId},amount_total:10000,payment_intent:'pi_test2'});
  assert.equal(wallet.view(parent).balance,0);
  assert.equal(wallet.view(parent).history.length,4);
  const disabled=createWallet(db,{stripeKey:'sk_live_fixture',webhookSecret:secret,purchaserEmails:[parent.email]});
  assert.equal(disabled.view(parent).checkoutEnabled,false);
  await assert.rejects(disabled.checkout(parent,'points_100'),{status:403});
 }finally{db.close()}
});
