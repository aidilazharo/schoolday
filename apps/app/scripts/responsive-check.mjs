import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {spawn} from 'node:child_process';
const server=spawn('npm',['run','preview','--',...(process.env.SCHOOLDAY_WEB_PATH==='/'?['--mode','pilot']:[]),'--host','127.0.0.1','--port','4173'],{stdio:'inherit'});
const url='http://127.0.0.1:4173'+(process.env.SCHOOLDAY_WEB_PATH||'/schoolday/');
let browser;
try{
 let ready=false;for(let n=0;n<60;n++){try{if((await fetch(url)).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500))}assert.ok(ready);
 browser=await chromium.launch({headless:true});await mkdir('responsive-screenshots',{recursive:true});
 const sizes=[[320,568],[390,844],[430,932],[844,390],[768,1024],[1024,768],[1440,900],[1920,1080],[600,750]];
 const base=(process.env.VITE_SCHOOLDAY_API_URL||'').replace(/\/+$/,'');
 for(const [width,height] of sizes){
  const page=await browser.newPage({viewport:{width,height},serviceWorkers:'block'});
  if(base){
   await page.route(base+'/v1/auth/**',async route=>{
    const p=route.request().url();
    const data=p.endsWith('/status')?{mode:'production',capabilities:{accountAuthentication:true,accountRegistration:true,privateSync:false,walletSettlement:false},registrationMode:'allowlist'}:p.endsWith('/verify')?{token:'fictional-test-session',user:{id:'fictional-test-user',fullName:'Fixture Tester',email:'fixture@example.invalid'}}:{requestId:'fixture-challenge'};
    await route.fulfill({json:data,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'content-type,authorization','access-control-allow-methods':'POST,OPTIONS'}});
   });
  }
  await page.goto(url);const startup=page.getByRole('dialog',{name:'Quick quiz'});await startup.waitFor();assert.ok(await startup.getByRole('button',{name:'Skip',exact:true}).isVisible());await page.screenshot({path:'responsive-screenshots/'+width+'x'+height+'-startup-quiz.png'});await startup.getByRole('button',{name:'Skip',exact:true}).click();await page.getByRole('heading',{name:'Sign in'}).waitFor();
  assert.equal(await page.locator('#sample').count(),0);
  assert.equal(await page.getByLabel('Password',{exact:true}).count(),0);
  assert.equal(await page.locator('[data-app-version]').textContent(),'v'+(process.env.SCHOOLDAY_VERSION||'0.0.1'));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:'responsive-screenshots/'+width+'x'+height+'-login.png'});
  await page.getByRole('button',{name:'Register',exact:true}).click();
  assert.ok(await page.getByLabel('Full name').isVisible());
  assert.ok(await page.getByLabel('NRIC (12 digits)').isVisible());
  assert.ok(await page.getByLabel('Email',{exact:true}).isVisible());
  assert.ok(await page.getByRole('button',{name:'Send login code'}).isDisabled());
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:'responsive-screenshots/'+width+'x'+height+'-register.png'});
  if(!base)assert.ok(await page.getByText('Account service is not configured. Ask the Schoolday administrator.').isVisible());
  await page.close();
 }
 console.log('Account flow responsive checks passed');
}finally{await browser?.close();server.kill()}
