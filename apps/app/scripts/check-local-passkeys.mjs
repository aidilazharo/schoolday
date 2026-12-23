// Browser-only interoperability on a synthetic loopback relying party.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';
import {createLocalPasskeyFixture} from '../../api/experimental/webauthn-fixture/ceremony.mjs';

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
   window.syntheticPasskeyBrowser={
    supported:browserPasskeysSupported(),
    register:options=>createBrowserPasskey(options),
    authenticate:options=>getBrowserPasskey(options)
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
 await page.waitForFunction(()=>typeof window.syntheticPasskeyBrowser==='object');
 assert.equal(await page.evaluate(()=>window.syntheticPasskeyBrowser.supported),true);
 // Only in-memory Playwright transport connects the browser to this local
 // verifier. The Vite server exposes no sign-in or verification endpoint.
 for(const scenario of ['valid','expired registration','expired assertion','wrong account','wrong credential']){
  console.log(scenario);
  await cdp.send('WebAuthn.clearCredentials',{authenticatorId});
  let now=0;
  const fixture=createLocalPasskeyFixture(url.origin,()=>now);
  const registration=await page.evaluate(options=>window.syntheticPasskeyBrowser.register(options),await fixture.registrationOptions());
  assert.equal(registration.verified,false,'Browser data alone is not verification');
  if(scenario==='expired registration'){
   now=60_000;
   assert.equal(await fixture.verifyRegistration(registration.response),false);
   continue;
  }
  assert.equal(await fixture.verifyRegistration(registration.response),true,'Node fixture did not verify registration');
  const authentication=await page.evaluate(options=>window.syntheticPasskeyBrowser.authenticate(options),await fixture.authenticationOptions());
  assert.equal(authentication.verified,false,'Browser data alone is not verification');
  const candidate=structuredClone(authentication.response);
  if(scenario==='expired assertion')now=60_000;
  if(scenario==='wrong account')candidate.response.userHandle='YWxpY2U';
  if(scenario==='wrong credential')candidate.id=candidate.rawId='Ym9i';
  assert.equal(await fixture.verifyAuthentication(candidate),scenario==='valid',scenario);
  assert.equal(await fixture.verifyAuthentication(authentication.response),false,'Challenge already consumed');
  assert.equal(typeof registration.response.rawId==='string'&&registration.response.rawId.length>0&&
   registration.response.rawId===authentication.response.rawId,true,'Synthetic ceremonies should use one opaque credential');
 }
 assert.equal(egress,0,'Local fixture must not attempt external requests');
 console.log('Loopback WebAuthn registration and authentication passed Node fixture verification; no external requests.');
}finally{
 try{
  if(cdp){
   try{if(authenticatorId)await cdp.send('WebAuthn.removeVirtualAuthenticator',{authenticatorId});}
   finally{await cdp.send('WebAuthn.disable').catch(()=>{});}
  }
 }finally{try{await browser?.close();}finally{await server.close();}}
}
