import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createBrevoSender} from '../src/brevo.mjs';
const env={BREVO_API_KEY:'synthetic-test-key',BREVO_SENDER_EMAIL:'cs@schoolday.my',BREVO_SENDER_NAME:'Schoolday',BREVO_REPLY_TO:'cs@schoolday.my'};
test('Brevo OTP uses scoped HTTPS request and reply-to',async()=>{
  const send=createBrevoSender(env,async(url,options)=>{
    assert.equal(url,'https://api.brevo.com/v3/smtp/email');assert.equal(options.headers['api-key'],env.BREVO_API_KEY);
    assert.equal(options.redirect,'error');const body=JSON.parse(options.body);assert.deepEqual(body.to,[{email:'qa@schoolday.my'}]);assert.deepEqual(body.sender,{email:'cs@schoolday.my',name:'Schoolday'});assert.equal(body.replyTo.email,'cs@schoolday.my');assert.match(body.textContent,/012345/);assert.match(body.textContent,/30 days/);assert.match(body.htmlContent,/data:image\/png;base64,/);assert.match(body.htmlContent,/Your login code/);
    return new Response(JSON.stringify({messageId:'synthetic'}),{status:201});
  });
  assert.equal(await send('qa@schoolday.my','012345'),true);
  await assert.rejects(send('qa@schoolday.my','<bad>'),/Invalid/);
});
test('Brevo errors never expose upstream response or credentials',async()=>{
  const logs=[];
  const send=createBrevoSender(env,async()=>new Response('secret-provider-response',{status:401}),line=>logs.push(line));
  await assert.rejects(send('qa@schoolday.my','123456'),{message:'Email delivery unavailable'});
  assert.deepEqual(logs,['Schoolday email delivery failed [brevo:http_401]']);
});

test('Brevo defaults to Schoolday customer service sender and reply-to',async()=>{
  const send=createBrevoSender({BREVO_API_KEY:'synthetic-test-key'},async(_url,options)=>{
    const body=JSON.parse(options.body);
    assert.deepEqual(body.sender,{email:'cs@schoolday.my',name:'Schoolday'});
    assert.deepEqual(body.replyTo,{email:'cs@schoolday.my'});
    return new Response(JSON.stringify({messageId:'synthetic'}),{status:201});
  });
  assert.equal(await send('qa@schoolday.my','123456'),true);
});
test('Explicit verified sender and reply-to configuration remains supported',async()=>{
  const send=createBrevoSender({...env,BREVO_SENDER_EMAIL:'verified@example.invalid',BREVO_REPLY_TO:'support@example.invalid'},async(_url,options)=>{
    const body=JSON.parse(options.body);
    assert.equal(body.sender.email,'verified@example.invalid');
    assert.equal(body.replyTo.email,'support@example.invalid');
    return new Response(JSON.stringify({messageId:'synthetic'}),{status:201});
  });
  assert.equal(await send('qa@schoolday.my','123456'),true);
});

test('resends display the original expiry and single-use warning',async()=>{const send=createBrevoSender(env,async(_url,options)=>{const body=JSON.parse(options.body);assert.match(body.textContent,/12 January 2027/);assert.match(body.htmlContent,/12 January 2027/);assert.match(body.textContent,/only once/);assert.doesNotMatch(body.textContent,/10 minutes/);return new Response(JSON.stringify({messageId:'synthetic'}),{status:201})});await send('qa@schoolday.my','012345',{expiresAt:Date.parse('2027-01-12T10:00:00Z')})});

test('retired demo and reserved example recipients never reach the Brevo API',async()=>{
 let requests=0;
 const send=createBrevoSender(env,async()=>{requests++;throw Error('Unexpected network request')});
 for(const recipient of ['demo@schoolday.my','DEMO@SCHOOLDAY.MY','test@example.com','TEST@EXAMPLE.COM','qa@example.net','qa@example.org','qa@sub.example.com','qa@example.invalid','qa@local.test']){
   await assert.rejects(send(recipient,'123456'),/Invalid email request/);
 }
 assert.equal(requests,0);
});

test('Brevo distinguishes login and registration OTP tags, including resends',async()=>{
 const tags=[];
 const send=createBrevoSender(env,async(_url,options)=>{
   tags.push(JSON.parse(options.body).tags);
   return new Response(JSON.stringify({messageId:'synthetic'}),{status:201});
 });
 await send('qa@schoolday.my','012345',{kind:'login'});
 await send('qa@schoolday.my','012345',{kind:'register'});
 await send('qa@schoolday.my','012345',{kind:'register',expiresAt:Date.parse('2027-01-12T10:00:00Z')});
 await send('qa@schoolday.my','012345');
 await assert.rejects(send('qa@schoolday.my','012345',{kind:'unknown'}),/Invalid OTP kind/);
 assert.deepEqual(tags,[['schoolday-login-otp'],['schoolday-registration-otp'],['schoolday-registration-otp'],['schoolday-login-otp']]);
});
