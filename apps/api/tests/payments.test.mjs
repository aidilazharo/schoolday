import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {packages,config,stripeEvent,googleValid,appleValid} from '../src/payments.mjs';
test('catalog is server-owned and live charging is always disabled',()=>{
 assert.equal(packages.length,10);
 for(const [i,p] of packages.entries()){assert.equal(p.points,(i+1)*100);assert.equal(p.amountSen,p.points*10);assert.equal(p.id,'points_'+p.points)}
 assert.deepEqual(config({SCHOOLDAY_PAYMENTS_MODE:'production',STRIPE_SECRET_KEY:'sk_live_fake',STRIPE_WEBHOOK_SECRET:'whsec_fake',SCHOOLDAY_GOOGLE_BILLING_SERVICE_ACCOUNT_JSON:'{}'}),{stripe:false,google:false,apple:false});
 assert.equal(config({SCHOOLDAY_PAYMENTS_MODE:'sandbox',STRIPE_SECRET_KEY:'sk_live_fake',STRIPE_WEBHOOK_SECRET:'whsec_fake'}).stripe,false);
 assert.equal(config({SCHOOLDAY_PAYMENTS_MODE:'sandbox',STRIPE_SECRET_KEY:'sk_test_fake',STRIPE_WEBHOOK_SECRET:'whsec_fake'}).stripe,true);
});
test('Stripe verifies raw body, signature, freshness and test mode',()=>{
 const now=1700000000000,secret='whsec_fixture',t=now/1000;
 const signed=body=>'t='+t+',v1='+createHmac('sha256',secret).update(t+'.').update(body).digest('hex');
 const raw=Buffer.from(JSON.stringify({livemode:false,type:'checkout.session.completed',data:{object:{payment_status:'paid'}}}));
 assert.ok(stripeEvent(raw,signed(raw),secret,now));
 assert.equal(stripeEvent(raw,signed(raw),secret,now+301000),null);
 assert.equal(stripeEvent(Buffer.concat([raw,Buffer.from(' ')]),signed(raw),secret,now),null);
 const live=Buffer.from(JSON.stringify({livemode:true,data:{object:{}}}));
 assert.equal(stripeEvent(live,signed(live),secret,now),null);
});
test('native receipts require completed sandbox transactions and exact account binding',()=>{
 const owner='11111111-1111-4111-8111-111111111111',product='points_100';
 const g={purchaseType:0,purchaseState:0,consumptionState:0,obfuscatedExternalAccountId:owner,productId:product,quantity:1};
 assert.equal(googleValid(g,owner,product),true);
 for(const x of [{purchaseType:undefined},{purchaseState:2},{obfuscatedExternalAccountId:'another'},{quantity:2}])assert.equal(googleValid({...g,...x},owner,product),false);
 const a={environment:'Sandbox',bundleId:'com.schoolday.aidilazhar',productId:product,transactionId:'123',appAccountToken:owner,type:'Consumable',quantity:1};
 assert.equal(appleValid(a,owner,product,'123'),true);
 for(const x of [{environment:'Production'},{productId:'points_200'},{appAccountToken:'other'},{revocationDate:1},{transactionId:'124'},{quantity:2}])assert.equal(appleValid({...a,...x},owner,product,'123'),false);
});
