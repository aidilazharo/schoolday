import {googleServiceAccount} from './google-service-account.mjs';

export function fcmCredentials(env=process.env){
 const project=env.SCHOOLDAY_FCM_PROJECT_ID;
 if(typeof project!=='string'||!project.trim())return null;
 const account=googleServiceAccount(env.SCHOOLDAY_FCM_SERVICE_ACCOUNT_BASE64,env.SCHOOLDAY_FCM_SERVICE_ACCOUNT_JSON);
 return account?.project_id===project&&account.client_email.endsWith('.iam.gserviceaccount.com')?account:null;
}
