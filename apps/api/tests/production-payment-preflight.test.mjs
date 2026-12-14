import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {productionCredentialStatus,productionPaymentPreflight} from '../src/production-payment-preflight.mjs';
const rsa=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{format:'pem',type:'pkcs8'}}).privateKey;
const ec=generateKeyPairSync('ec',{namedCurve:'prime256v1',privateKeyEncoding:{format:'pem',type:'pkcs8'}}).privateKey;
const account={type:'service_account',project_id:'test',client_email:'test@test.iam.gserviceaccount.com',private_key:rsa,token_uri:'https://oauth2.googleapis.com/token'};
const env={SCHOOLDAY_PAYMENTS_MODE:'production',STRIPE_SECRET_KEY:'rk_live_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',SCHOOLDAY_GOOGLE_BILLING_B64:Buffer.from(JSON.stringify(account)).toString('base64'),SCHOOLDAY_APPLE_IAP_KEY_PEM:ec.replace(/\n/g,'\\n'),SCHOOLDAY_APPLE_IAP_KEY_ID:'ABCDEFGHIJ',SCHOOLDAY_APPLE_IAP_ISSUER_ID:'11111111-1111-4111-8111-111111111111'};
const catalog=Array.from({length:10},(_,i)=>({productId:'points_'+(i+1)*100,packageName:'com.schoolday.aidilazhar'}));
test('production credential format accepts restricted and standard live keys, rejects test and invalid keys',()=>{
 assert.deepEqual(productionCredentialStatus(env),{mode:'production',stripe:true,google:true,apple:true});
 assert.equal(productionCredentialStatus({...env,STRIPE_SECRET_KEY:'sk_live_fixture'}).stripe,true);
 assert.equal(productionCredentialStatus({...env,STRIPE_SECRET_KEY:'sk_test_fixture'}).stripe,false);
 assert.equal(productionCredentialStatus({...env,SCHOOLDAY_GOOGLE_BILLING_B64:'invalid',SCHOOLDAY_GOOGLE_BILLING_SERVICE_ACCOUNT_JSON:JSON.stringify(account)}).google,false);
 assert.equal(productionCredentialStatus({...env,SCHOOLDAY_APPLE_IAP_KEY_PEM:rsa}).apple,false);
});
test('sandbox and disabled modes make no provider requests',async()=>{
 for(const mode of ['sandbox','disabled']){
  const r=await productionPaymentPreflight({env:{...env,SCHOOLDAY_PAYMENTS_MODE:mode},fetchImpl:()=>assert.fail('unexpected request'),getGoogleToken:()=>assert.fail('unexpected token')});
  assert.equal(r.providerAuthenticationReady,false);assert.equal(r.liveChargingEnabled,false);assert.equal(r.providers.stripe.status,'skipped');
 }
});
test('checks production endpoints, handles pagination and never enables live charging',async()=>{
 let calls=0;
 const r=await productionPaymentPreflight({env,now:1700000000000,getGoogleToken:async c=>{assert.equal(c.client_email,account.client_email);return 'fixture-token'},fetchImpl:async(url,init)=>{
  calls++;assert.equal(init.redirect,'error');assert.ok(init.headers.Authorization.startsWith('Bearer '));
  if(url.startsWith('https://api.stripe.com/')){assert.equal(init.headers.Authorization,'Bearer rk_live_fixture');assert.equal(init.method,undefined);return Response.json({data:[{livemode:true}]})}
  if(url.startsWith('https://androidpublisher.googleapis.com/')){
   assert.equal(init.headers.Authorization,'Bearer fixture-token');
   return Response.json(url.includes('pageToken=next')?{oneTimeProducts:catalog.slice(5)}:{oneTimeProducts:catalog.slice(0,5),nextPageToken:'next'});
  }
  assert.match(url,/^https:\/\/api\.storekit(?:-sandbox)?\.apple\.com\/inApps\/v1\/notifications\/history$/);assert.equal(init.method,'POST');assert.equal(JSON.parse(init.body).endDate,1700000000000);
  const token=init.headers.Authorization.slice(7);const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url'));assert.equal(claims.bid,'com.schoolday.aidilazhar');assert.equal(claims.aud,'appstoreconnect-v1');
  return Response.json({notificationHistory:[]});
 }});
 assert.equal(calls,5);assert.equal(r.providerAuthenticationReady,true);assert.equal(r.liveChargingEnabled,false);assert.equal(r.providers.stripe.webhookSignatureVerified,false);assert.equal(r.providers.apple.signedTransactionVerified,false);
 assert.ok(!JSON.stringify(r).includes('fixture'));
});
test('provider errors are independent and never expose response bodies or secrets',async()=>{
 const r=await productionPaymentPreflight({env,getGoogleToken:async()=>{throw Error('secret fixture')},fetchImpl:async url=>url.includes('stripe.com')?new Response('secret fixture',{status:403}):Response.json({notificationHistory:[]})});
 assert.deepEqual(r.providers.stripe,{status:'http_error',httpStatus:403});assert.equal(r.providers.google.status,'unavailable');assert.equal(r.providers.apple.status,'ok');assert.equal(r.providerAuthenticationReady,false);assert.ok(!JSON.stringify(r).includes('fixture'));
});
test('rejects test Stripe response and reports missing Google products',async()=>{
 const r=await productionPaymentPreflight({env,getGoogleToken:async()=> 'token',fetchImpl:async url=>Response.json(url.includes('stripe.com')?{data:[{livemode:false}]}:url.includes('googleapis.com')?{oneTimeProducts:catalog.slice(0,1)}:{notificationHistory:[]})});
 assert.equal(r.providers.stripe.status,'unexpected_response');assert.equal(r.providers.google.status,'catalog_incomplete');assert.equal(r.providers.google.missingProducts.length,9);assert.equal(r.liveChargingEnabled,false);
});

test('partial production authentication is independent of Apple sandbox success',async()=>{
 const flags={...env,SCHOOLDAY_STRIPE_LIVE_CHECKOUT:'true',SCHOOLDAY_GOOGLE_LIVE_CHECKOUT:'true',SCHOOLDAY_APPLE_LIVE_CHECKOUT:'true'};
 const r=await productionPaymentPreflight({env:flags,getGoogleToken:async()=> 'token',fetchImpl:async url=>{
  if(url.includes('stripe.com'))return Response.json({data:[]});
  if(url.includes('googleapis.com'))return Response.json({oneTimeProducts:catalog});
  if(url.includes('sandbox'))return Response.json({notificationHistory:[]});
  return new Response('',{status:401});
 }});
 assert.equal(r.providerAuthenticationReady,false);assert.equal(r.anyProviderAuthenticationReady,true);
 assert.deepEqual(r.availableProviders,['stripe','google']);assert.equal(r.appleSandbox.status,'ok');
 assert.equal(r.appleDiagnostic,'production_access_rejected_sandbox_authenticated');
 assert.equal(r.liveTransactionVerified,false);
});
test('Google empty catalogue response is not reported as authentication success or a parser crash',async()=>{
 const r=await productionPaymentPreflight({env,getGoogleToken:async()=> 'token',fetchImpl:async url=>url.includes('googleapis.com')?new Response(null,{status:204}):Response.json(url.includes('stripe.com')?{data:[]}:{notificationHistory:[]})});
 assert.equal(r.providers.google.status,'catalog_incomplete');assert.equal(r.providers.google.httpStatus,204);assert.equal(r.providers.google.missingProducts.length,10);
 assert.equal(r.authenticationByProvider.google,false);
});
test('provider diagnostic reasons are allowlisted and raw messages never leak',async()=>{
 const r=await productionPaymentPreflight({env,getGoogleToken:async()=> 'token',fetchImpl:async url=>url.includes('googleapis.com')?Response.json({error:{status:'PERMISSION_DENIED',message:'secret fixture',details:[{reason:'SERVICE_DISABLED'},{reason:'secret fixture'}]}},{status:403}):Response.json(url.includes('stripe.com')?{data:[]}:{notificationHistory:[]})});
 assert.deepEqual(r.providers.google.reasons,['PERMISSION_DENIED','SERVICE_DISABLED']);
 assert.equal(JSON.stringify(r).includes('secret fixture'),false);
});
