import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createBrevoSender} from '../src/brevo.mjs';
const env={BREVO_API_KEY:'synthetic-test-key',BREVO_SENDER_EMAIL:'cs@schoolday.my',BREVO_SENDER_NAME:'Schoolday',BREVO_REPLY_TO:'cs@schoolday.my'};
test('Brevo login code uses scoped HTTPS request and reply-to',async()=>{
  const send=createBrevoSender(env,async(url,options)=>{
    assert.equal(url,'https://api.brevo.com/v3/smtp/email');assert.equal(options.headers['api-key'],env.BREVO_API_KEY);
    assert.equal(options.redirect,'error');const body=JSON.parse(options.body);assert.deepEqual(body.to,[{email:'test@example.invalid'}]);assert.deepEqual(body.sender,{email:'cs@schoolday.my',name:'Schoolday'});assert.equal(body.replyTo.email,'cs@schoolday.my');assert.deepEqual(body.tags,['schoolday-login-code']);assert.equal(body.subject,'Schoolday – Your Login Code');assert.match(body.textContent,/012345/);assert.match(body.textContent,/30 days/);assert.match(body.htmlContent,/data:image\/png;base64,/);assert.match(body.htmlContent,/Your login code/);
    return new Response(JSON.stringify({messageId:'synthetic'}),{status:201});
  });
  assert.equal(await send('test@example.invalid','012345'),true);
  await assert.rejects(send('test@example.invalid','<bad>'),/Invalid/);
});
test('Brevo errors never expose upstream response or credentials',async()=>{
  const logs=[];
  const send=createBrevoSender(env,async()=>new Response('secret-provider-response',{status:401}),line=>logs.push(line));
  await assert.rejects(send('test@example.invalid','123456'),{message:'Email delivery unavailable'});
  assert.deepEqual(logs,['Schoolday email delivery failed [brevo:http_401]']);
});

test('Brevo defaults to Schoolday customer service sender and reply-to',async()=>{
  const send=createBrevoSender({BREVO_API_KEY:'synthetic-test-key'},async(_url,options)=>{
    const body=JSON.parse(options.body);
    assert.deepEqual(body.sender,{email:'cs@schoolday.my',name:'Schoolday'});
    assert.deepEqual(body.replyTo,{email:'cs@schoolday.my'});
    return new Response(JSON.stringify({messageId:'synthetic'}),{status:201});
  });
  assert.equal(await send('test@example.invalid','123456'),true);
});
test('Explicit verified sender and reply-to configuration remains supported',async()=>{
  const send=createBrevoSender({...env,BREVO_SENDER_EMAIL:'verified@example.invalid',BREVO_REPLY_TO:'support@example.invalid'},async(_url,options)=>{
    const body=JSON.parse(options.body);
    assert.equal(body.sender.email,'verified@example.invalid');
    assert.equal(body.replyTo.email,'support@example.invalid');
    return new Response(JSON.stringify({messageId:'synthetic'}),{status:201});
  });
  assert.equal(await send('test@example.invalid','123456'),true);
});

test('resends display the original expiry and reusable login-code wording',async()=>{const send=createBrevoSender(env,async(_url,options)=>{const body=JSON.parse(options.body);assert.match(body.textContent,/12 January 2027/);assert.match(body.htmlContent,/12 January 2027/);assert.match(body.textContent,/multiple times/);assert.match(body.htmlContent,/multiple times/);assert.doesNotMatch(body.textContent,/only once/);assert.doesNotMatch(body.htmlContent,/only once/);assert.doesNotMatch(body.textContent,/10 minutes/);return new Response(JSON.stringify({messageId:'synthetic'}),{status:201})});await send('test@example.invalid','012345',{expiresAt:Date.parse('2027-01-12T10:00:00Z')})});

test('recovery messages distinguish one-time recovery from reusable login',async()=>{
  const send=createBrevoSender(env,async(_url,options)=>{
    const body=JSON.parse(options.body);
    assert.deepEqual(body.tags,['schoolday-recovery-code']);
    assert.match(body.subject,/recovery/i);
    assert.match(body.textContent,/works once/);
    assert.match(body.htmlContent,/signs out your previous sessions/);
    assert.doesNotMatch(body.textContent,/multiple times/);
    return new Response(JSON.stringify({messageId:'synthetic'}),{status:201});
  });
  await send('test@example.invalid','012345',{kind:'recover',expiresAt:1800000000000});
});

test('profile copy OTP uses a dedicated template with no sign-in or data delivery claim',async()=>{
 const send=createBrevoSender(env,async(_url,options)=>{
  const body=JSON.parse(options.body);
  assert.deepEqual(body.tags,['schoolday-profile-copy-code']);
  assert.match(body.subject,/profile copy/i);
  assert.match(body.textContent,/works once.+session that requested it/);
  assert.match(body.textContent,/cannot sign you in/);
  assert.doesNotMatch(body.textContent,/30 days|sign-in is valid/);
  assert.match(body.htmlContent,/10 minutes/);
  return new Response(JSON.stringify({messageId:'synthetic'}),{status:201});
 });
 await send('test@example.invalid','654321',{kind:'profile-copy'});
});

test('owner export verification identifies the expanded scope without including records',async()=>{
 const send=createBrevoSender(env,async(_url,options)=>{
  const body=JSON.parse(options.body);
  for(const message of [body.textContent,body.htmlContent]){
   assert.match(message,/profile and preferences export verification code/);
   assert.match(message,/cannot sign you in/);
  }
  return new Response(JSON.stringify({messageId:'synthetic'}),{status:201});
 });
 await send('test@example.invalid','123456',{kind:'profile-copy',ownerExport:true});
});
