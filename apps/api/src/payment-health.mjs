import {GoogleAuth} from 'google-auth-library';
import {productionCredentialStatus,productionPaymentPreflight,checkoutFlags} from './production-payment-preflight.mjs';
const ledgerTables=['production_payment_orders','production_payment_adjustments','production_payment_authorizations','production_wallet_spends','production_checkout_intents'];
const grants=[['production_payment_orders','SELECT'],['production_payment_orders','INSERT'],['production_payment_adjustments','SELECT'],['production_payment_adjustments','INSERT'],['production_payment_authorizations','SELECT'],['production_wallet_spends','SELECT'],['production_wallet_spends','INSERT'],['production_checkout_intents','SELECT'],['production_checkout_intents','INSERT']];
const getGoogleToken=async credentials=>new GoogleAuth({credentials,scopes:['https://www.googleapis.com/auth/androidpublisher']}).getAccessToken();
export function createPaymentHealth({pool,accountRoutes,env=process.env,preflight=productionPaymentPreflight,clock=Date.now}={}){
 let cached=null,pending=null,checkedAt=0;
 async function inspect(){
  const config=productionCredentialStatus(env),flags=checkoutFlags(env);
  const configured=Object.fromEntries(['stripe','google','apple'].map(name=>[name,flags[name]&&config[name]===true]));
  let ledger='disabled';
  if(config.mode==='production'&&pool&&accountRoutes){
   try{
    const r=await pool.query("SELECT count(*)::integer AS count FROM unnest($1::text[]) AS t(name) WHERE to_regclass('public.'||t.name) IS NOT NULL",[ledgerTables]);
    const col=await pool.query("SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='nric_adult_confirmed') AS allowed");
    if(r.rows[0]?.count!==ledgerTables.length||col.rows[0]?.allowed!==true)ledger='migration_required';
    else{
     const p=await pool.query("SELECT bool_and(has_table_privilege(current_user,'public.'||t.name,t.privilege)) AND has_column_privilege(current_user,'public.production_checkout_intents','checkout_id','UPDATE') AS allowed FROM unnest($1::text[],$2::text[]) AS t(name,privilege)",[grants.map(g=>g[0]),grants.map(g=>g[1])]);
     ledger=p.rows[0]?.allowed===true?'ready':'permissions_required';
    }
   }catch{ledger='unavailable'}
  }
  let remote=null;
  if(config.mode==='production'&&pool&&accountRoutes){
   try{remote=await preflight({env,getGoogleToken})}catch{}
  }
  const providers=Object.fromEntries(['stripe','google','apple'].map(name=>{
   const authentication=remote?.providers?.[name]?.status??'unverified';
   return [name,{checkoutEnabled:flags[name],credentialsConfigured:config[name]===true,authentication,readyForPurchaseVerification:ledger==='ready'&&configured[name]&&authentication==='ok'}];
  }));
  // This is a readiness probe only. It cannot establish successful charging or settlement.
  return {mode:config.mode,ledger,providers,appleSandbox:remote?.appleSandbox?.status??'unverified',walletSettlement:Object.values(providers).some(p=>p.readyForPurchaseVerification),allProvidersReady:Object.values(providers).every(p=>p.readyForPurchaseVerification),liveTransactionVerified:false,check:'read-only'};
 }
 async function paymentHealth(){
  if(cached&&clock()-checkedAt<60000)return cached;
  if(!pending)pending=inspect().then(value=>{cached=value;checkedAt=clock();return value}).finally(()=>{pending=null});
  // Do not pile up requests behind an unresponsive provider; return a conservative result.
  let timer;
  try{return await Promise.race([pending,new Promise(resolve=>{timer=setTimeout(()=>resolve({mode:productionCredentialStatus(env).mode,ledger:'unverified',providers:{},appleSandbox:'unverified',walletSettlement:false,allProvidersReady:false,liveTransactionVerified:false,check:'read-only',reason:'probe_timeout'}),4000)})])}
  finally{clearTimeout(timer)}
 }
 paymentHealth.snapshot=()=>cached&&clock()-checkedAt<60000?cached:null;
 return paymentHealth;
}
