// Local synthetic wallet fixture. Never contacts a payment provider.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-wallet-fixture.html',entry='/__sd-wallet-fixture.js',id='\0sd-wallet-fixture';
const server=await createServer({
 mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-payment-wallet',
  configureServer(vite){
   vite.middlewares.use(html,(_req,res)=>{
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.end('<!doctype html><title>Local wallet fixture</title><div id="root"></div><script type="module" src="'+entry+'"></script>');
   });
  },
  resolveId(url){if(url===entry)return id},
  load(url){if(url===id)return `
   import {createElement,useState} from 'react';
   import {createRoot} from 'react-dom/client';
   import {LivePayments} from '/src/LivePayments.tsx';
   const root='/v1/auth/payments';
   const fixtureMode=new URL(location.href).searchParams.get('status');
   let resolveCheckout,requested=[],walletReads=0;
   window.fixture={requests:()=>requested.slice(),walletReads:()=>walletReads,finish(url){resolveCheckout({url})}};
   async function request(path,body,token){
    if(path===root&&!body&&fixtureMode==='recover'&&++walletReads<3)throw Error('Synthetic temporary outage');
    if(path===root&&!body)return {
     mode:fixtureMode&&fixtureMode!=='sandbox-disabled'?'production':'sandbox',
     balance:token==='new-wallet'?99:0,
     providers:{stripe:!fixtureMode&&token!=='new-wallet',google:false,apple:false},
     purchaseStatus:fixtureMode==='authorized'?{stripeAuthorized:true}:fixtureMode==='unverified'?{stripeAuthorized:false}:undefined,
     packages:[{id:'fixture-points',points:100,amountSen:1000}],orders:[],
    };
    if(path===root+'/stripe/checkout'&&body?.confirmRealPayment===false){
     requested.push({token,productId:body.productId,orderId:body.orderId});
     return new Promise(resolve=>{resolveCheckout=resolve});
    }
    throw Error('Unexpected fixture route');
   }
   function Host(){
    const [wallet,setWallet]=useState('old-wallet');
    window.fixture.change=setWallet;
    return wallet?createElement(LivePayments,{token:wallet,request}):createElement('h1',null,'Wallet closed');
   }
   createRoot(document.getElementById('root')).render(createElement(Host));
  `},
 }],
});
let browser;
try{
 await server.listen();
 const url=new URL(html,server.resolvedUrls.local[0]);
 browser=await chromium.launch(process.env.SCHOOLDAY_TEST_CHROMIUM?{executablePath:process.env.SCHOOLDAY_TEST_CHROMIUM}:{});
 const context=await browser.newContext({serviceWorkers:'block'});
 const blocked=[],errors=[];
 await context.route('**/*',route=>{
  if(new URL(route.request().url()).origin===url.origin)return route.continue();
  blocked.push(route.request().url());return route.abort();
 });
 for(const next of ['', 'new-wallet']){
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  page.on('dialog',dialog=>dialog.accept());
  await page.goto(url.href);
  const pack=page.getByRole('button',{name:'100 points · RM 10.00 test'});
  await pack.waitFor();

  // A mounted wallet still reports an invalid response; a retry reuses the order ID.
  await pack.click();
  await page.waitForFunction(()=>window.fixture.requests().length===1);
  await page.evaluate(()=>window.fixture.finish('https://invalid.example/'));
  await page.getByRole('status').filter({hasText:'Invalid checkout URL'}).waitFor();
  await pack.click();
  await page.waitForFunction(()=>window.fixture.requests().length===2);
  const requests=await page.evaluate(()=>window.fixture.requests());
  assert.deepEqual(requests,[requests[0],requests[0]]);
  assert.equal(requests[0].token,'old-wallet');

  await page.evaluate(next=>window.fixture.change(next),next);
  const destination=next?page.getByRole('heading',{name:'99 test credits'}):page.getByRole('heading',{name:'Wallet closed'});
  await destination.waitFor();
  // This fake Stripe-shaped destination is intercepted; not one byte is sent.
  // Give the app event loop a turn to start a navigation if the handler is stale.
  await page.evaluate(()=>window.fixture.finish('https://checkout.stripe.com/c/pay/fixture'));
  try{await destination.waitFor({timeout:1500})}catch{}
  await page.waitForTimeout(200);
  assert.equal(blocked.length,0,'A checkout from an old wallet must not attempt external navigation');
  assert.equal(page.url(),url.href);
  assert.ok(await destination.isVisible());
  if(next)assert.ok(await pack.isDisabled(),'A replacement wallet cannot inherit the old account checkout eligibility');
  await page.close();
 }
 for(const [status,message,isTest] of [
  ['authorized','Web checkout is currently unavailable. Your purchase history is still available.',false],
  ['unverified','Web checkout requires verified purchase authorization.',false],
  ['unknown','Web checkout is currently unavailable. Your purchase history is still available.',false],
  ['sandbox-disabled','Stripe test checkout is currently unavailable.',true],
 ]){
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  const statusUrl=new URL(url);
  statusUrl.searchParams.set('status',status);
  await page.goto(statusUrl.href);
  await page.getByText(message,{exact:true}).waitFor({timeout:3000});
  const pack=page.getByRole('button',{name:'100 points · RM 10.00'+(isTest?' test':''),exact:true});
  assert.ok(await pack.isDisabled(),'Checkout stays off independently of the display message');
  assert.deepEqual(await page.evaluate(()=>window.fixture.requests()),[]);
  await page.close();
 }
 // The same wallet can return after a temporary outage. All requests are synthetic.
 const recovery=await context.newPage();
 recovery.on('pageerror',error=>errors.push(error.message));
 const recoveryUrl=new URL(url);
 recoveryUrl.searchParams.set('status','recover');
 await recovery.goto(recoveryUrl.href);
 const refresh=recovery.getByRole('button',{name:'Refresh purchases'});
 const unavailable=recovery.getByRole('status').filter({hasText:'Purchase wallet unavailable'});
 await unavailable.waitFor();
 await refresh.click();
 await recovery.waitForFunction(()=>window.fixture.walletReads()===2);
 await unavailable.waitFor();
 await refresh.click();
 await recovery.getByRole('heading',{name:'0 purchased points'}).waitFor();
 await recovery.getByRole('heading',{name:'Purchase history'}).waitFor();
 assert.ok(await recovery.getByRole('button',{name:'100 points · RM 10.00',exact:true}).isDisabled());
 await unavailable.waitFor({state:'hidden',timeout:1500});
 assert.deepEqual(await recovery.evaluate(()=>window.fixture.requests()),[]);
 await recovery.close();
 assert.deepEqual(errors,[]);
 console.log('Local wallet: retry keeps order ID; closing or replacing the wallet discards delayed checkout; disabled wallets display the correct reason; a successful refresh clears a temporary outage.');
}finally{
 await browser?.close();
 await server.close();
}
