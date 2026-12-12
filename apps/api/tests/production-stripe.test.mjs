import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {productionStripeEnabled,validLiveCheckout,productionRoute} from '../src/production-stripe.mjs';
import {stripeEvent} from '../src/payments.mjs';
const env={SCHOOLDAY_PAYMENTS_MODE:'production',SCHOOLDAY_STRIPE_LIVE_CHECKOUT:'true',STRIPE_SECRET_KEY:'rk_live_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture'};
test('live checkout is separately opted in and rejects sandbox keys',()=>{
 assert.equal(productionStripeEnabled(env),true);
 assert.equal(productionStripeEnabled({...env,STRIPE_SECRET_KEY:'sk_live_fixture'}),true);
 assert.equal(productionStripeEnabled({...env,STRIPE_SECRET_KEY:'sk_test_fixture'}),false);
 assert.equal(productionStripeEnabled({...env,SCHOOLDAY_STRIPE_LIVE_CHECKOUT:'false'}),false);
});
test('live webhook signature, timestamp and environment must match',()=>{
 const now=1700000000000,t=now/1000,raw=Buffer.from(JSON.stringify({livemode:true,data:{object:{}}}));
 const sig='t='+t+',v1='+createHmac('sha256',env.STRIPE_WEBHOOK_SECRET).update(t+'.').update(raw).digest('hex');
 assert.ok(stripeEvent(raw,sig,env.STRIPE_WEBHOOK_SECRET,now,true));
 assert.equal(stripeEvent(raw,sig,env.STRIPE_WEBHOOK_SECRET,now),null);
 assert.equal(stripeEvent(raw,sig,env.STRIPE_WEBHOOK_SECRET,now+301000,true),null);
});
test('live receipt must match stored checkout, MYR total and metadata',()=>{
 const intent={id:'order',checkout_id:'cs_live_fixture',amount_minor:1000};
 const o={id:intent.checkout_id,livemode:true,mode:'payment',payment_status:'paid',currency:'myr',amount_total:1000,payment_intent:'pi_fixture',metadata:{schoolday_order:intent.id}};
 assert.equal(validLiveCheckout(o,intent),true);
 for(const patch of [{livemode:false},{id:'cs_test_fixture'},{payment_status:'unpaid'},{currency:'usd'},{amount_total:999},{metadata:{}},{payment_intent:null}])assert.equal(validLiveCheckout({...o,...patch},intent),false);
});
test('production checkout fails closed without migration or verified adult authorization',async()=>{
 const args={path:'/v1/auth/payments/stripe/checkout',req:{method:'POST'},user:{id:'11111111-1111-4111-8111-111111111111'},pool:{query:async()=>({rows:[{allowed:false}]})},body:async()=>({}),rate:async()=>{},one:async()=>({ready:false}),fail:(status,message)=>{throw Object.assign(Error(message),{status})},clock:()=>0,env,packages:[]};
 await assert.rejects(productionRoute(args),{status:503});
 await assert.rejects(productionRoute({...args,one:async()=>({ready:true})}),{status:403});
});
