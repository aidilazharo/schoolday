const email = value => typeof value==='string' && value.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
export function createBrevoSender(env, fetcher=fetch) {
  const key=env.BREVO_API_KEY, sender=env.BREVO_SENDER_EMAIL||'cs@schoolday.my', name=env.BREVO_SENDER_NAME||'Schoolday', reply=env.BREVO_REPLY_TO||sender;
  if (!key || !email(sender) || (reply && !email(reply)) || name.length>100 || /[\r\n]/.test(name)) throw Error('Brevo configuration invalid');
  return async (recipient,code) => {
    if(!email(recipient)||!/^\d{6}$/.test(code)) throw Error('Invalid email request');
    const text='Your Schoolday login code is '+code+'. It expires in 10 minutes. After verification, your sign-in is valid for up to 30 days. Do not share the code.';
    try {
      const response=await fetcher('https://api.brevo.com/v3/smtp/email',{
        method:'POST',headers:{'api-key':key,'Content-Type':'application/json','Accept':'application/json'},
        body:JSON.stringify({sender:{email:sender,name},to:[{email:recipient}],subject:'Schoolday login code',textContent:text,htmlContent:'<p>'+text+'</p>',...(reply?{replyTo:{email:reply}}:{}),tags:['schoolday-otp']}),
        signal:AbortSignal.timeout(10000),redirect:'error'
      });
      if(response.status!==201) throw Error('Delivery rejected');
      const result=await response.json();
      if(typeof result.messageId!=='string'||!result.messageId)throw Error('Missing delivery receipt');
      return true;
    } catch { throw Error('Email delivery unavailable'); }
  };
}
