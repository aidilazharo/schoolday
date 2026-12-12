import {GoogleAuth} from 'google-auth-library';
import {productionPaymentPreflight} from '../src/production-payment-preflight.mjs';

try{
 const result=await productionPaymentPreflight({getGoogleToken:async credentials=>{
  const auth=new GoogleAuth({credentials,scopes:['https://www.googleapis.com/auth/androidpublisher']});
  return auth.getAccessToken();
 }});
 console.log(JSON.stringify(result,null,2));
 if(!result.providerAuthenticationReady)process.exitCode=1;
}catch{
 console.error('Production payment preflight failed; check runtime configuration and provider connectivity.');
 process.exitCode=1;
}
