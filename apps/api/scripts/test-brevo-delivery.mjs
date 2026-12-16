import {createBrevoSender,isDeliveryRecipient} from '../src/brevo.mjs';
if(process.env.SCHOOLDAY_ALLOW_EMAIL_SMOKE!=='yes')throw Error('Explicit email smoke test approval required');
const recipient=process.env.BREVO_TEST_RECIPIENT;
if(!isDeliveryRecipient(recipient))throw Error('A real, authorized smoke-test recipient is required; retired demo and reserved addresses are not allowed');
const kind=process.env.BREVO_TEST_OTP_KIND||'login';
await createBrevoSender(process.env)(recipient,'000000',{kind});
console.log('Brevo accepted test email; no login challenge or session was created');
