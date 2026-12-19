// Browser-only interoperability on a synthetic loopback relying party.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-local-passkeys.html',entry='/__sd-local-passkeys.mjs',entryId='\0sd-local-passkeys';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 plugins:[{
  name:'synthetic-local-passkeys',
  configureServer(vite){vite.middlewares.use(html,(_req,res)=>{
   res.setHeader('Content-Type','text/html');
   res.end('<!doctype html><title>Synthetic local passkeys</title><script type="module" src="'+entry+'"></script>');
  })},
  resolveId(url){if(url===entry)return entryId},
  load(url){if(url===entryId)return `
   import {browserPasskeysSupported,createBrowserPasskey,getBrowserPasskey} from '/src/browserPasskeys.ts';
   window.runSyntheticPasskeyCeremony=async()=>{
    const bytes=()=>crypto.getRandomValues(new Uint8Array(32));
    const encoded=value=>btoa(String.fromCharCode(...value)).replace(/=+$/,'').replace(/\\+/g,'-').replace(/\\//g,'_');
    const origin=location.origin,rpId=location.hostname;
    const creationChallenge=bytes(),assertionChallenge=bytes();
    function clientMatches(response,type,challenge){
     const input=response.response.clientDataJSON.replace(/-/g,'+').replace(/_/g,'/');
     const client=JSON.parse(atob(input));
     return client.origin===origin&&client.type===type&&client.challenge===encoded(challenge)&&!client.crossOrigin;
    }
    if(!browserPasskeysSupported())return {supported:false};
    const registration=await createBrowserPasskey({
     challenge:encoded(creationChallenge),rp:{id:rpId,name:'Synthetic loopback fixture'},
     user:{id:encoded(bytes()),name:'fixture@example.invalid',displayName:'Synthetic fixture'},
     pubKeyCredParams:[{type:'public-key',alg:-7}],
     authenticatorSelection:{residentKey:'required',userVerification:'required'},
     attestation:'none',timeout:10000
    });
    const assertion=await getBrowserPasskey({
     challenge:encoded(assertionChallenge),rpId,userVerification:'required',
     allowCredentials:[{type:'public-key',id:registration.response.rawId}],timeout:10000
    });
    return {
     registration:clientMatches(registration.response,'webauthn.create',creationChallenge),
     assertion:clientMatches(assertion.response,'webauthn.get',assertionChallenge),
     sameCredential:typeof registration.response.rawId==='string'&&registration.response.rawId.length>0&&
      registration.response.rawId===assertion.response.rawId,
     browserOnly:registration.verified===false&&assertion.verified===false,
    };
   };
  `;}
 }]
});
let browser,cdp,authenticatorId;
try{
 await server.listen();
 const url=new URL(html,server.resolvedUrls.local[0]);
 assert.equal(url.hostname,'127.0.0.1');
 // Chromium WebAuthn expects a domain-shaped RP ID rather than an IP.
 url.hostname='localhost';
 browser=await chromium.launch(process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE?{executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE}:{});
 const context=await browser.newContext({serviceWorkers:'block'});
 let egress=0;
 await context.route('**/*',route=>{
  if(new URL(route.request().url()).origin===url.origin)return route.continue();
  egress++;
  return route.abort();
 });
 const page=await context.newPage();
 cdp=await context.newCDPSession(page);
 await cdp.send('WebAuthn.enable');
 ({authenticatorId}=await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{
  protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,
  isUserVerified:true,automaticPresenceSimulation:true
 }}));
 await page.goto(url.href);
 await page.waitForFunction(()=>typeof window.runSyntheticPasskeyCeremony==='function');
 const result=await page.evaluate(()=>window.runSyntheticPasskeyCeremony());
 assert.deepEqual(result,{registration:true,assertion:true,sameCredential:true,browserOnly:true});
 assert.equal(egress,0,'Local fixture must not attempt external requests');
 console.log('Loopback WebAuthn registration and assertion matched one synthetic credential; no external requests.');
}finally{
 try{
  if(cdp){
   try{if(authenticatorId)await cdp.send('WebAuthn.removeVirtualAuthenticator',{authenticatorId});}
   finally{await cdp.send('WebAuthn.disable').catch(()=>{});}
  }
 }finally{try{await browser?.close();}finally{await server.close();}}
}
