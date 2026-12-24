import {loginEmail} from './login-email.mjs';
const email = value => typeof value==='string' && value.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
export function createBrevoSender(env, fetcher=fetch, warn=console.warn) {
  const key=env.BREVO_API_KEY, sender=env.BREVO_SENDER_EMAIL||'cs@schoolday.my', name=env.BREVO_SENDER_NAME||'Schoolday', reply=env.BREVO_REPLY_TO||sender;
  if (!key || !email(sender) || (reply && !email(reply)) || name.length>100 || /[\r\n]/.test(name)) throw Error('Brevo configuration invalid');
  return async (recipient,code,options={}) => {
    if(!email(recipient)||!/^\d{6}$/.test(code)) throw Error('Invalid email request');
    const recovery=options.kind==='recover';
    const copy=options.kind==='profile-copy';
    const passkey=options.kind==='passkey-management';
    const message=passkey?'Schoolday: your passkey management verification code is '+code+'. It works once for the requested action, in your current session, for up to 10 minutes. It cannot sign you in. If you did not request it, ignore this message.':copy?'Schoolday: your '+(options.ownerExport===true?'profile and preferences export':'basic profile')+' verification code is '+code+'. It works once, in the Schoolday session that requested it, for up to 10 minutes. It cannot sign you in. If you did not request this code, ignore this message.':null;
    const {text,html}=(copy||passkey)?{text:message,html:'<p>'+message+'</p>'}:loginEmail(code,options.expiresAt,recovery);
    let stage='transport';
    try {
      const response=await fetcher('https://api.brevo.com/v3/smtp/email',{
        method:'POST',headers:{'api-key':key,'Content-Type':'application/json','Accept':'application/json'},
        body:JSON.stringify({sender:{email:sender,name},to:[{email:recipient}],subject:passkey?'Schoolday – Passkey Verification Code':copy?'Schoolday – Your Profile Copy Code':recovery?'Schoolday – Your Account Recovery Code':'Schoolday – Your Login Code',textContent:text,htmlContent:html,...(reply?{replyTo:{email:reply}}:{}),tags:[passkey?'schoolday-passkey-management':copy?'schoolday-profile-copy-code':recovery?'schoolday-recovery-code':'schoolday-login-code']}),
        signal:AbortSignal.timeout(10000),redirect:'error'
      });
      if(response.status!==201) {
        const status=Number.isInteger(response.status)&&response.status>=100&&response.status<=599?response.status:'unknown';
        stage='http_'+status;
        throw Error('Delivery rejected');
      }
      stage='invalid_receipt';
      const result=await response.json();
      if(typeof result.messageId!=='string'||!result.messageId)throw Error('Missing delivery receipt');
      return true;
    } catch {
      // Never log provider response bodies, addresses, API keys, codes or message IDs.
      try { warn('Schoolday email delivery failed [brevo:'+stage+']'); } catch {}
      throw Error('Email delivery unavailable');
    }
  };
}
