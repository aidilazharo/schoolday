import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {chromium} from 'playwright';
import {preview} from 'vite';
import pg from '../../api/node_modules/pg/lib/index.js';
import {databaseConfig} from '../../api/src/database.mjs';
import {createAccountRoutes} from '../../api/src/accounts.mjs';
import {createApi} from '../../api/src/server.mjs';
import {migrate} from '../../api/scripts/migrate-postgres.mjs';

// Use an otherwise empty database named sd012_fixture_* on loopback only.
const config=databaseConfig(process.env,{allowLocalTest:true});
assert.equal(process.env.SCHOOLDAY_DB_LOCAL_TEST,'yes');
assert.ok(config&&config.ssl===false&&/^sd012_fixture_[a-z0-9]+$/.test(config.database));
const pool=new pg.Pool(config);
assert.equal((await pool.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public'")).rows[0].n,0);
await migrate(pool);
await pool.query(await readFile(new URL('../../api/experimental/sd012-passkeys.sql',import.meta.url),'utf8'));
await pool.query(await readFile(new URL('../../api/experimental/sd013-device-links.sql',import.meta.url),'utf8'));
const web=await preview({mode:'pilot',preview:{host:'localhost',port:0}});
const url=web.resolvedUrls.local[0],origin=new URL(url).origin;
assert.match(origin,/^http:\/\/localhost:/);
const fictive='https://schoolday-ci.example.invalid',email='passkey-fixture@example.invalid',mail=new Map();
let now=Date.now(),expireNextLogin=false,denyWrongBinding=true;
const opt={pool,clock:()=>now,secret:randomBytes(32).toString('hex'),allowedEmails:[email],origins:[origin],sendCode:async(e,c,options)=>mail.set(e,{code:c,kind:options?.kind})};
const routes=createAccountRoutes({...opt,deviceLinkEnabled:true,passkeyFixture:{rpID:'localhost',origins:[origin]}});
const server=createApi({pool,accountRoutes:routes,deviceLinkEnabled:true,registrationEnabled:true,origins:[origin],mode:'production',emailConfigured:true});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let base='http://127.0.0.1:'+server.address().port;const originalBase=base;
let sessionCookie='',bindingCookie='',account='',browser,disabledServer;
const captured=[];
const call=async(path,data,options={})=>{
 const headers={'X-Schoolday-Client':'web',Origin:options.origin??origin,'X-Schoolday-Expected-Account':options.account??account};
 const v=options.cookie??[sessionCookie,bindingCookie].filter(Boolean).join('; ');
 if(v)headers.Cookie=v;
 const response=await fetch(base+path,{method:data===undefined?'GET':'POST',headers:{...headers,...(data===undefined?{}:{'Content-Type':'application/json'})},...(data===undefined?{}:{body:JSON.stringify(data)})});
 const payload=await response.json();
 for(const cookie of response.headers.getSetCookie()){
  const part=cookie.split(';')[0];assert.match(cookie,/Secure; HttpOnly; SameSite=Strict/);
  if(part.startsWith('__Host-schoolday_session='))sessionCookie=part.endsWith('=')?'':part;
  if(part.startsWith('__Host-schoolday_passkey='))bindingCookie=part.endsWith('=')?'':part;
 }
 return {status:response.status,payload,cookies:response.headers.getSetCookie()};
};
const p=(action,data,opts)=>call('/v1/auth/passkeys/'+action,data,opts);
const code=()=>mail.get(email)?.code;
try{
 const registered=await call('/v1/auth/register',{email,fullName:'Synthetic Passkey Tester',nric:'900101010099',adult:true,consent:true});assert.equal(registered.status,200);
 const signed=await call('/v1/auth/verify',{requestId:registered.payload.requestId,code:code()});assert.equal(signed.status,200);account=signed.payload.user.id;
 assert.equal((await p('list',{}, {account:'another-account'})).status,401);
 assert.equal((await p('list',{}, {origin:'https://unapproved.example.invalid'})).status,403);
 browser=await chromium.launch({executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined});
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1320,height:900}});
 const page=await context.newPage();page.setDefaultTimeout(12000);

 const cdp=await context.newCDPSession(page);
 await cdp.send('WebAuthn.enable');
 await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
 const cors={'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'content-type,x-schoolday-client,x-schoolday-expected-account,authorization','access-control-allow-methods':'GET,POST,OPTIONS','cache-control':'no-store'};
 await page.route('**/*',async route=>{
  const req=route.request(),target=new URL(req.url());
  if(target.origin===origin)return route.continue();
  if(target.origin!==fictive)return route.abort();
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  const data=req.method()==='POST'?req.postDataJSON():undefined;
  // Loopback API exercises all account and passkey paths. Browser-origin cookies
  // are relayed in-memory by this harness because the built API URL is fictive.
  if(target.pathname.startsWith('/v1/auth/passkeys/'))captured.push({path:target.pathname,data,cookie:[sessionCookie,bindingCookie].filter(Boolean).join('; ')});
  if(target.pathname==='/v1/auth/passkeys/login'){
   if(denyWrongBinding){denyWrongBinding=false;assert.equal((await call(target.pathname,data,{cookie:'__Host-schoolday_passkey='+'e'.repeat(64)})).status,400);}
   if(expireNextLogin){expireNextLogin=false;now+=60000;}
  }
  const result=await call(target.pathname,data,{account:req.headers()['x-schoolday-expected-account']??account});
  return route.fulfill({status:result.status,json:result.payload,headers:cors});
 });
 await page.goto(url);
 const skip=page.getByRole('dialog',{name:'Quick quiz'}).getByRole('button',{name:'Skip',exact:true});
 if(await skip.waitFor({state:'visible',timeout:2000}).then(()=>true).catch(()=>false))await skip.click();
 const profile=page.getByRole('button',{name:'Profile',exact:true});
 await profile.click();await page.getByRole('button',{name:'Add passkey'}).click();
 await page.getByLabel('Passkey verification code').waitFor();await page.getByLabel('Passkey verification code').fill(code());
 assert.equal(mail.get(email).kind,'passkey-management');
 await page.getByRole('button',{name:'Confirm add passkey'}).click();
 await page.getByText('Passkey added.',{exact:true}).waitFor();
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM sd012_credentials WHERE user_id=$1',[account])).rows[0].n,1);
 const enrollment=captured.find(r=>r.path.endsWith('/enroll'));
 assert.equal((await call(enrollment.path,enrollment.data,{cookie:enrollment.cookie})).status,400,'registration replay');
 assert.equal((await p('login-options',{email})).status,403);
 const revokedCookie=sessionCookie;
 await page.getByRole('button',{name:'Sign out',exact:true}).click();
 await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();sessionCookie=revokedCookie;await page.reload();
 if(await skip.waitFor({state:'visible',timeout:2000}).then(()=>true).catch(()=>false))await skip.click();
 await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor(); const emailField=page.getByLabel('Email',{exact:true});await emailField.click();await emailField.pressSequentially(email);
 expireNextLogin=true;
 await page.getByRole('button',{name:'Sign in with passkey'}).click();
 await page.getByText(/Invalid or expired passkey request/).waitFor();
 assert.equal((await pool.query("SELECT count(*)::int AS n FROM sd012_challenges WHERE action='login'")).rows[0].n,0);
 assert.equal(sessionCookie,revokedCookie,'expired attempt must not issue a session');
 // A discoverable credential must never sign in a different requested account.
 await emailField.fill('');await emailField.pressSequentially('unrelated@example.invalid');
 await page.getByRole('button',{name:'Sign in with passkey'}).click();
 await page.getByText(/Invalid or expired passkey request/).waitFor();
 assert.equal(sessionCookie,revokedCookie,'wrong account must not issue a session');
 await emailField.fill('');await emailField.pressSequentially(email);
 await page.getByRole('button',{name:'Sign in with passkey'}).click();
 await profile.waitFor();
 assert.notEqual(sessionCookie,revokedCookie);assert.equal(bindingCookie,'','successful authentication clears temporary binding');
 const login=captured.findLast(r=>r.path.endsWith('/login'));
 assert.equal((await call(login.path,login.data,{cookie:login.cookie})).status,400,'authentication replay');
 if(await skip.waitFor({state:'visible',timeout:2000}).then(()=>true).catch(()=>false))await skip.click();
 await profile.click();
 await page.getByRole('button',{name:'Remove passkey 1'}).click();
 await page.getByLabel('Passkey verification code').waitFor();await page.getByLabel('Passkey verification code').fill(code());
 await page.getByRole('button',{name:'Confirm remove passkey'}).click();
 await page.getByText('Passkey removed.',{exact:true}).waitFor();
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM sd012_credentials')).rows[0].n,0);
 // Re-enroll, then disable passkeys at runtime before ordinary recovery.
 await page.getByRole('button',{name:'Add passkey'}).click();
 await page.getByLabel('Passkey verification code').waitFor();await page.getByLabel('Passkey verification code').fill(code());
 await page.getByRole('button',{name:'Confirm add passkey'}).click();
 await page.getByText('Passkey added.',{exact:true}).waitFor();
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM sd012_credentials')).rows[0].n,1);
 const oldSession=sessionCookie;
 // Combined feature regression: link a second browser while passkeys are enrolled.
 const status=await call('/v1/auth/status');assert.equal(status.payload.capabilities.passkeys,true);assert.equal(status.payload.capabilities.deviceLink,true);
 const linkStart=await call('/v1/auth/device-link/start',{email},{cookie:''});assert.equal(linkStart.status,200);
 const linkBinding=linkStart.cookies.find(c=>c.startsWith('__Host-schoolday_link=')).split(';')[0];
 const linkChallenge=linkStart.payload.challenge;
 assert.equal((await call('/v1/auth/device-link/approve',{challenge:linkChallenge,confirm:true},{cookie:oldSession})).status,200);
 const linkRedeem=await call('/v1/auth/device-link/redeem',{challenge:linkChallenge},{cookie:linkBinding});assert.equal(linkRedeem.status,200);
 const linkedCookie=linkRedeem.cookies.find(c=>c.startsWith('__Host-schoolday_session=')).split(';')[0];
 assert.notEqual(linkedCookie,oldSession);sessionCookie=oldSession;
 assert.equal((await call('/v1/auth/session',undefined,{cookie:linkedCookie})).status,200);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM device_links')).rows[0].n,1);
 disabledServer=createApi({pool,accountRoutes:createAccountRoutes(opt),origins:[origin],mode:'production',emailConfigured:true});
 await new Promise(resolve=>disabledServer.listen(0,'127.0.0.1',resolve));
 base='http://127.0.0.1:'+disabledServer.address().port;
 assert.equal((await p('list',{})).status,404);
 assert.equal((await call('/v1/auth/device-link/list',{})).status,404);
 const recovery=await call('/v1/auth/recover',{email},{cookie:''});assert.equal(recovery.status,200);
 const recoveryCode=code();
 await pool.query("CREATE FUNCTION sd012_fail_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'synthetic failure'; END;$$; CREATE TRIGGER sd012_fail_cleanup BEFORE DELETE ON sd012_credentials FOR EACH ROW EXECUTE FUNCTION sd012_fail_cleanup()");
 const failed=await call('/v1/auth/verify',{requestId:recovery.payload.requestId,code:recoveryCode},{cookie:''});assert.equal(failed.status,500);
 assert.equal((await call('/v1/auth/session',undefined,{cookie:oldSession})).status,200);
 assert.equal((await call('/v1/auth/session',undefined,{cookie:linkedCookie})).status,200);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM device_links')).rows[0].n,1);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM sd012_credentials')).rows[0].n,1);
 await pool.query('DROP TRIGGER sd012_fail_cleanup ON sd012_credentials; DROP FUNCTION sd012_fail_cleanup()');
 const recovered=await call('/v1/auth/verify',{requestId:recovery.payload.requestId,code:recoveryCode},{cookie:''});assert.equal(recovered.status,200);assert.equal(recovered.payload.recovered,true);
 assert.equal((await call('/v1/auth/session',undefined,{cookie:oldSession})).status,401);
 assert.equal((await call('/v1/auth/session',undefined,{cookie:linkedCookie})).status,401);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM device_links')).rows[0].n,0);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM sd012_credentials')).rows[0].n,0);
 // Invalid codes cannot reset the five-attempt budget, and a proof can be used only once.
 base=originalBase;now+=16*60000;
 const proof=await p('email',{action:'enroll'});assert.equal(proof.status,200);
 const freshCode=code(),wrongCode=freshCode==='000000'?'000001':'000000';
 for(let i=0;i<5;i++)assert.equal((await p('confirm',{requestId:proof.payload.requestId,code:wrongCode})).status,400);
 assert.equal((await p('confirm',{requestId:proof.payload.requestId,code:freshCode})).status,400);
 assert.equal((await pool.query('SELECT attempts FROM sd012_challenges WHERE id=$1',[proof.payload.requestId])).rows[0].attempts,5);
 const renewed=await p('email',{action:'enroll'});assert.equal(renewed.status,200);
 const renewedCode=code();
 const options=await p('confirm',{requestId:renewed.payload.requestId,code:renewedCode});assert.equal(options.status,200);
 assert.equal((await p('confirm',{requestId:renewed.payload.requestId,code:renewedCode})).status,400);
 assert.equal((await p('list',{}, {origin:'http://localhost:1'})).status,403);
 // Fill the account's cap after email confirmation; a valid response cannot exceed it.
 const capResponse=await page.evaluate(async options=>(await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)})).toJSON(),options.payload.options);
 for(let i=0;i<10;i++)await pool.query('INSERT INTO sd012_credentials(id,user_id,public_key,counter,created) VALUES($1,$2,$3,0,$4)',[Buffer.from('synthetic-cap-'+i).toString('base64url'),account,Buffer.from([0]),now]);
 assert.equal((await p('enroll',{requestId:options.payload.requestId,response:capResponse})).status,400);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM sd012_credentials')).rows[0].n,10);
 console.log('Passkey lifecycle: actual UI enrollment, sign-in, email-confirmed removal, replay/origin/account/binding/expiry checks and recovery while disabled (including linked browser revocation and rollback) passed.');
}finally{
 await browser?.close();if(disabledServer){disabledServer.closeAllConnections();await new Promise(resolve=>disabledServer.close(resolve));}server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await web.httpServer?.close();await pool.end();
}
