import {createBrevoSender} from '../src/brevo.mjs';
if(process.env.SCHOOLDAY_ALLOW_EMAIL_SMOKE!=='yes')throw Error('Explicit email smoke test approval required');
const recipient=process.env.BREVO_TEST_RECIPIENT;
if(!recipient)throw Error('Test recipient required');
await createBrevoSender(process.env)(recipient,'000000');
console.log('Brevo accepted test email; no login challenge or session was created');
