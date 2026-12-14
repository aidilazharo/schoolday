import {GoogleAuth} from 'google-auth-library';
import {productionPaymentPreflight} from '../src/production-payment-preflight.mjs';

try{
 const args=process.argv.slice(2);
 const selected=args.length===1&&/^--provider=(stripe|google|apple)$/.test(args[0])?args[0].split('=')[1]:null;
 if(args.length&&!selected)throw Error('Use --provider=stripe, --provider=google or --provider=apple');
 const result=await productionPaymentPreflight({getGoogleToken:async credentials=>{
  const auth=new GoogleAuth({credentials,scopes:['https://www.googleapis.com/auth/androidpublisher']});
  return auth.getAccessToken();
 }});
 console.log(JSON.stringify(result,null,2));
 if(selected?result.authenticationByProvider[selected]!==true:!result.providerAuthenticationReady)process.exitCode=1;
}catch{
 console.error('Production payment preflight failed; check runtime configuration and provider connectivity.');
 process.exitCode=1;
}
