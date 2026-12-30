import {useEffect,useLayoutEffect,useState,useRef} from 'react';
type View={accountId?:string;mode:string;balance:number;purchaseStatus?:{stripeAuthorized?:boolean};themeUnlocked?:boolean;themePurchased?:boolean;providers:{stripe:boolean;google:boolean;apple:boolean};packages:{id:string;points:number;amountSen:number}[];orders:{id:string;productId:string;credits:number;amountSen:number;provider:string;status:string;created:number}[]};
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
const root='/v1/auth/payments';
type WalletProps={token:string;request:Request;onTheme?:(enabled:boolean,accountId?:string)=>void};
export function LivePayments(props:WalletProps){
 // A changed session starts a new wallet, without the previous checkout or balance.
 return <PurchaseWallet key={props.token} {...props}/>;
}
function PurchaseWallet({token,request,onTheme}:WalletProps){
 const [data,setData]=useState<View|null>(null),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const [unavailable,setUnavailable]=useState(false);
 const pending=useRef<{id:string;product:string}|null>(null);
 const mounted=useRef(false);
 useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 useEffect(()=>{let active=true;request<View>(root,undefined,token).then(v=>{if(active){setData(v);setUnavailable(false);onTheme?.(v.themeUnlocked===true,v.accountId)}}).catch(()=>{if(active){setData(null);onTheme?.(false);setUnavailable(true)}});return()=>{active=false}},[token,revision]);
 const live=data?.mode==='production';
 const checkoutStatus=data?.providers.stripe
  ?(live?'Authorized buyer · Stripe live checkout':'Approved parent tester · Stripe test checkout')
  :!live?'Stripe test checkout is currently unavailable.'
  :data?.purchaseStatus?.stripeAuthorized===false?'Web checkout requires verified purchase authorization.'
  :'Web checkout is currently unavailable. Your purchase history is still available.';
 async function buy(p:View['packages'][number]){
  if(busy||!data?.providers.stripe||!window.confirm(live?'Pay RM '+(p.amountSen/100).toFixed(2)+' for '+p.points+' purchased points? This is a real payment. Points cannot be withdrawn or transferred.':'Open Stripe TEST checkout for '+p.points+' sandbox credits? No real money.'))return;
  setBusy(true);setNotice('');
  try{
   if(pending.current?.product!==p.id)pending.current={id:crypto.randomUUID(),product:p.id};
   const r=await request<{url:string}>(root+'/stripe/checkout',{productId:p.id,orderId:pending.current.id,confirmRealPayment:live},token);
   if(!mounted.current)return;
   const u=new URL(r.url);
   if(u.protocol!=='https:'||u.hostname!=='checkout.stripe.com'||u.username||u.password||u.port)throw Error('Invalid checkout URL');
   location.assign(u.href);
  }catch(e){
   if(mounted.current){setNotice(e instanceof Error?e.message:'Checkout unavailable');setBusy(false)}
  }
 }
 async function unlock(){
  if(busy||!live||!window.confirm('Spend 10 purchased points to unlock the decorative profile theme?'))return;
  setBusy(true);try{await request(root+'/theme/unlock',{},token);setRevision(n=>n+1);setNotice('Profile theme updated.')}catch(e){setNotice(e instanceof Error?e.message:'Theme unavailable')}finally{setBusy(false)}
 }
 return <section className="live-card" aria-label="Purchase wallet"><h3>{live?'Purchased points wallet':'Sandbox purchase wallet'}</h3><p>{live?'Purchased points are separate from activity points. Essential features remain free. No transfers or cash-out.':'Test credits only. They cannot be spent, transferred, withdrawn or counted in rankings.'}</p>{(unavailable||notice)&&<p role="status">{unavailable?'Purchase wallet unavailable. Activity points are unaffected.':notice}</p>}{data&&<><h2>{data.balance} {live?'purchased points':'test credits'}</h2><p>{checkoutStatus}</p><div className="live-purchase-grid">{data.packages.map(p=><button type="button" key={p.id} disabled={busy||!data.providers.stripe} onClick={()=>void buy(p)}>{p.points} points · RM {(p.amountSen/100).toFixed(2)}{live?'':' test'}</button>)}</div>{live&&<><h3>Decorative profile theme</h3><p>{data.themeUnlocked?'Unlocked · applied to your profile':data.themePurchased?'Temporarily unavailable after refund adjustment':'Unlock for 10 purchased points.'}</p><button type="button" disabled={busy||!!data.themePurchased||data.balance<10} onClick={()=>void unlock()}>Unlock theme</button><p>For payment or refund support, use Me → Support.</p></>}<h3>Purchase history</h3>{data.orders.length?data.orders.map(o=><p key={o.id}>{o.credits} points · {o.provider} · {o.status} · {new Date(o.created).toLocaleString()}</p>):<p>No purchases.</p>}</>}<button type="button" disabled={busy} onClick={()=>setRevision(n=>n+1)}>Refresh purchases</button></section>
}
