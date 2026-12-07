import {randomUUID,createHmac,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
export const catalog=JSON.parse(readFileSync(new URL('./points-catalog.json',import.meta.url),'utf8'));
export class WalletError extends Error{constructor(status,message){super(message);this.status=status}}
const fail=(status,message)=>{throw new WalletError(status,message)};
export function createWallet(db,{stripeKey='',webhookSecret='',purchaserEmails=[],clock=Date.now,fetcher=fetch}={}){
 const configured=typeof stripeKey==='string'&&stripeKey.startsWith('sk_test_')&&typeof webhookSecret==='string'&&webhookSecret.startsWith('whsec_');
 const allowed=u=>configured&&purchaserEmails.includes(u.email);
 db.exec(`
 CREATE TABLE IF NOT EXISTS point_orders(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),package_id TEXT NOT NULL,points INTEGER NOT NULL,amount_sen INTEGER NOT NULL,provider TEXT NOT NULL,session_id TEXT UNIQUE,payment_id TEXT UNIQUE,status TEXT NOT NULL CHECK(status IN ('pending','paid','reversed')),created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS point_ledger(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),order_id TEXT NOT NULL REFERENCES point_orders(id),kind TEXT NOT NULL CHECK(kind IN ('credit','reversal')),delta INTEGER NOT NULL,created INTEGER NOT NULL,UNIQUE(order_id,kind));
 CREATE TABLE IF NOT EXISTS point_reversals(payment_id TEXT PRIMARY KEY,created INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS point_ledger_user ON point_ledger(user_id,created);
 `);
 const balance=u=>Number(db.prepare('SELECT COALESCE(SUM(delta),0) AS total FROM point_ledger WHERE user_id=?').get(u.id).total);
 function view(u){
   return {balance:balance(u),currency:'POINT',catalogVersion:catalog.version,checkoutEnabled:allowed(u),mode:configured?'test':'disabled',packages:catalog.packages,actions:catalog.actions,free:catalog.free,history:db.prepare('SELECT kind,delta,created FROM point_ledger WHERE user_id=? ORDER BY created DESC LIMIT 50').all(u.id)};
 }
 async function checkout(u,packageId){
   if(!allowed(u))fail(403,'Purchases are not enabled for this approved parent tester');
   const pack=catalog.packages.find(p=>p.id===packageId);
   if(!pack)fail(400,'Select a valid points package');
   const id=randomUUID();
   db.prepare("INSERT INTO point_orders(id,user_id,package_id,points,amount_sen,provider,status,created) VALUES(?,?,?,?,?,'stripe','pending',?)").run(id,u.id,pack.id,pack.points,pack.amountSen,clock());
   const params=new URLSearchParams({
     mode:'payment',success_url:'https://app.schoolday.my/?payment=returned',cancel_url:'https://app.schoolday.my/?payment=cancelled',
     'payment_method_types[0]':'card','payment_method_types[1]':'fpx',
     'line_items[0][price_data][currency]':'myr','line_items[0][price_data][unit_amount]':String(pack.amountSen),
     'line_items[0][price_data][product_data][name]':'Schoolday '+pack.points+' test points',
     'line_items[0][quantity]':'1','metadata[order_id]':id,'payment_intent_data[metadata][order_id]':id
   });
   let response;
   try{response=await fetcher('https://api.stripe.com/v1/checkout/sessions',{method:'POST',headers:{Authorization:'Bearer '+stripeKey,'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':id},body:params,signal:AbortSignal.timeout(15000)})}catch{fail(503,'Checkout unavailable')}
   if(!response.ok)fail(503,'Checkout unavailable');
   const session=await response.json();
   let url;try{url=new URL(session.url)}catch{fail(503,'Invalid checkout response')}
   if(url.protocol!=='https:'||url.hostname!=='checkout.stripe.com'||typeof session.id!=='string'||!session.id.startsWith('cs_test_'))fail(503,'Invalid checkout response');
   db.prepare('UPDATE point_orders SET session_id=? WHERE id=? AND session_id IS NULL').run(session.id,id);
   return {url:url.href,orderId:id,mode:'test'};
 }
 function verify(raw,signature){
   if(!configured)fail(503,'Payments are disabled');
   if(typeof signature!=='string'||signature.length>4096)fail(400,'Invalid signature');
   const parts=signature.split(',').map(v=>v.split('='));
   const t=parts.filter(p=>p[0]==='t');
   if(t.length!==1||!/^\d+$/.test(t[0][1])||Math.abs(Math.floor(clock()/1000)-Number(t[0][1]))>300)fail(400,'Invalid signature');
   const expected=createHmac('sha256',webhookSecret).update(t[0][1]+'.').update(raw).digest();
   if(!parts.some(([k,v])=>k==='v1'&&/^[0-9a-f]{64}$/.test(v||'')&&timingSafeEqual(expected,Buffer.from(v,'hex'))))fail(400,'Invalid signature');
   let e;try{e=JSON.parse(raw.toString('utf8'))}catch{fail(400,'Invalid event')}
   if(e.livemode!==false||!e.data?.object)fail(400,'Test events only');
   return e;
 }
 function transaction(fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}}
 function reverse(order){
   if(order.status!=='paid')return;
   db.prepare("INSERT OR IGNORE INTO point_ledger VALUES(?,?,?,'reversal',?,?)").run(randomUUID(),order.user_id,order.id,-order.points,clock());
   db.prepare("UPDATE point_orders SET status='reversed' WHERE id=?").run(order.id);
 }
 function webhook(raw,signature){
   const e=verify(raw,signature),o=e.data.object;
   if(['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(e.type)){
     if(o.payment_status!=='paid')return {ok:true};
     transaction(()=>{
       const order=db.prepare('SELECT * FROM point_orders WHERE id=?').get(String(o.metadata?.order_id||''));
       if(!order||order.provider!=='stripe'||order.session_id!==o.id||o.mode!=='payment'||o.currency!=='myr'||o.amount_total!==order.amount_sen||typeof o.payment_intent!=='string'||!o.payment_intent.startsWith('pi_'))fail(409,'Order verification failed');
       if(order.status!=='pending'){if(order.payment_id!==o.payment_intent)fail(409,'Payment mismatch');return}
       db.prepare("UPDATE point_orders SET status='paid',payment_id=? WHERE id=?").run(o.payment_intent,order.id);
       db.prepare("INSERT INTO point_ledger VALUES(?,?,?,'credit',?,?)").run(randomUUID(),order.user_id,order.id,order.points,clock());
       if(db.prepare('SELECT 1 FROM point_reversals WHERE payment_id=?').get(o.payment_intent))reverse({...order,status:'paid'});
     });
   }else if(e.type==='charge.refunded'||e.type==='charge.dispute.created'){
     // Conservative full reversal for any refund/dispute; manual review for partial refunds or won disputes.
     if(typeof o.payment_intent!=='string'||!o.payment_intent.startsWith('pi_'))fail(400,'Invalid reversal');
     transaction(()=>{
       db.prepare('INSERT OR IGNORE INTO point_reversals VALUES(?,?)').run(o.payment_intent,clock());
       const order=db.prepare('SELECT * FROM point_orders WHERE payment_id=?').get(o.payment_intent);
       if(order)reverse(order);
     });
   }
   return {ok:true};
 }
 return {view,checkout,webhook};
}
