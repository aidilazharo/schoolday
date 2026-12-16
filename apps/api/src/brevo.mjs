import {loginEmail} from './login-email.mjs';
const email = value => typeof value==='string' && value.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
// Retired demo mailbox and reserved documentation domains must never reach Brevo.
export function isDeliveryRecipient(value) {
  if (!email(value)) return false;
  const normalized=value.toLowerCase(), domain=normalized.split('@').at(-1);
  if (normalized==='demo@schoolday.my') return false;
  if (['example.com','example.net','example.org'].some(d=>domain===d||domain.endsWith('.'+d))) return false;
  if (['invalid','test','example','localhost'].some(d=>domain===d||domain.endsWith('.'+d))) return false;
  return true;
}
export function createBrevoSender(env, fetcher=fetch, warn=console.warn) {
  const key=env.BREVO_API_KEY, sender=env.BREVO_SENDER_EMAIL||'cs@schoolday.my', name=env.BREVO_SENDER_NAME||'Schoolday', reply=env.BREVO_REPLY_TO||sender;
  if (!key || !email(sender) || (reply && !email(reply)) || name.length>100 || /[\r\n]/.test(name)) throw Error('Brevo configuration invalid');
  return async (recipient,code,options={}) => {
    if(!isDeliveryRecipient(recipient)||!/^\d{6}$/.test(code)) throw Error('Invalid email request');
    const kind=options.kind??'login';
    if(kind!=='login'&&kind!=='register') throw Error('Invalid OTP kind');
    const tag=kind==='register'?'schoolday-registration-otp':'schoolday-login-otp';
    const {text,html}=loginEmail(code,options.expiresAt);
    let stage='transport';
    try {
      const response=await fetcher('https://api.brevo.com/v3/smtp/email',{
        method:'POST',headers:{'api-key':key,'Content-Type':'application/json','Accept':'application/json'},
        body:JSON.stringify({sender:{email:sender,name},to:[{email:recipient}],subject:'Schoolday login code',textContent:text,htmlContent:html,...(reply?{replyTo:{email:reply}}:{}),tags:[tag]}),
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
