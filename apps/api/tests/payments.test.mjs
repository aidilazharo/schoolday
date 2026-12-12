import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,generateKeyPairSync} from 'node:crypto';
import {GoogleAuth} from 'google-auth-library';
import {packages,config,stripeEvent,googleValid,appleValid,paymentRoute} from '../src/payments.mjs';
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

const account={
 type:'service_account',project_id:'billing-test',client_email:'billing@billing-test.iam.gserviceaccount.com',
 private_key:generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{format:'pem',type:'pkcs8'}}).privateKey,
 token_uri:'https://oauth2.googleapis.com/token'
};
const encode=value=>Buffer.from(JSON.stringify(value,null,2)+'\n').toString('base64');
const sandbox={SCHOOLDAY_PAYMENTS_MODE:'sandbox',SCHOOLDAY_PARENT_TEST_EMAILS:'parent@example.invalid'};
const legacy={...sandbox,SCHOOLDAY_GOOGLE_BILLING_SERVICE_ACCOUNT_JSON:JSON.stringify(account)};

test('Google Play accepts the Base64 file or legacy JSON and only exposes sandbox flags',()=>{
 const encoded={...sandbox,SCHOOLDAY_GOOGLE_BILLING_B64:encode(account)};
 for(const env of [encoded,legacy,{...legacy,SCHOOLDAY_GOOGLE_BILLING_B64:''}]){
  assert.deepEqual(config(env),{stripe:false,google:true,apple:false});
  assert.equal(config({...env,SCHOOLDAY_PAYMENTS_MODE:'production'}).google,false);
 }
 assert.equal(config({...sandbox,SCHOOLDAY_FCM_SERVICE_ACCOUNT_BASE64:encode(account)}).google,false);
});

test('invalid Google Play credentials disable only Google and never fall back to stale JSON',()=>{
 const env={...legacy,STRIPE_SECRET_KEY:'sk_test_example',STRIPE_WEBHOOK_SECRET:'whsec_example'};
 for(const bad of [encode(account)+'!',Buffer.from('{broken').toString('base64'),encode({project_info:{}}),
  encode({...account,type:'authorized_user'}),encode({...account,client_email:''}),
  encode({...account,private_key:'broken'}),encode({...account,token_uri:'https://example.invalid/token'})]){
  assert.deepEqual(config({...env,SCHOOLDAY_GOOGLE_BILLING_B64:bad}),{stripe:true,google:false,apple:false});
 }
 assert.equal(config({...sandbox,SCHOOLDAY_GOOGLE_BILLING_SERVICE_ACCOUNT_JSON:'{broken'}).google,false);
});

test('purchase verification passes the decoded account to Google and keeps the tester gate',async t=>{
 const env={...legacy,SCHOOLDAY_GOOGLE_BILLING_B64:encode({...account,client_email:'new@billing-test.iam.gserviceaccount.com'})};
 const auth=t.mock.method(GoogleAuth.prototype,'getAccessToken',async function(){
  const credentials=await this.getCredentials();
  assert.equal(credentials.client_email,'new@billing-test.iam.gserviceaccount.com');
  assert.ok(credentials.private_key===account.private_key);
  return 'test-access';
 });
 const request=t.mock.method(globalThis,'fetch',async()=>Response.json({purchaseType:0,purchaseState:2}));
 const verify=email=>paymentRoute({
  env,path:'/v1/auth/payments/google/verify',req:{method:'POST'},user:{email,id:'tester'},
  one:async()=>({ready:true}),rate:async()=>{},body:async()=>({productId:'points_100',token:'example_token'}),
  fail:(status,message)=>{throw Object.assign(Error(message),{status})}
 });
 await assert.rejects(verify('other@example.invalid'),{status:403});
 assert.equal(auth.mock.callCount(),0);
 // Pending purchases must stop before any ledger write or consumption.
 await assert.rejects(verify(sandbox.SCHOOLDAY_PARENT_TEST_EMAILS),{status:409});
 assert.equal(auth.mock.callCount(),1);
 assert.equal(request.mock.callCount(),1);
});
