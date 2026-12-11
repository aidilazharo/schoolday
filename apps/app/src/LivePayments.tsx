import {useEffect,useState,useRef} from 'react';
type View={mode:string;balance:number;providers:{stripe:boolean;google:boolean;apple:boolean};packages:{id:string;points:number;amountSen:number}[];orders:{id:string;productId:string;credits:number;amountSen:number;provider:string;status:string;created:number}[]};
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
const root='/v1/auth/payments';
export function LivePayments({token,request}:{token:string;request:Request}){
 const [data,setData]=useState<View|null>(null),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const pending=useRef<{id:string;product:string}|null>(null);
 useEffect(()=>{let active=true;request<View>(root,undefined,token).then(v=>{if(active)setData(v)}).catch(()=>{if(active)setNotice('Purchase wallet unavailable. Activity points are unaffected.')});return()=>{active=false}},[token,revision]);
 async function buy(p:View['packages'][number]){
  if(busy||!data?.providers.stripe||!window.confirm('Open Stripe TEST checkout for '+p.points+' sandbox credits? Use test payment details only. No real money or usable credits.'))return;
  setBusy(true);setNotice('');
  try{if(pending.current?.product!==p.id)pending.current={id:crypto.randomUUID(),product:p.id};const r=await request<{url:string}>(root+'/stripe/checkout',{productId:p.id,orderId:pending.current.id},token);const u=new URL(r.url);if(u.protocol!=='https:'||u.hostname!=='checkout.stripe.com'||u.username||u.password||u.port)throw Error('Invalid checkout URL');location.assign(u.href)}
  catch(e){setNotice(e instanceof Error?e.message:'Checkout unavailable');setBusy(false)}
 }
 return <section className="live-card" aria-label="Purchase wallet"><h3>Sandbox purchase wallet</h3><p>Test credits only. They cannot be spent, transferred, withdrawn or counted in rankings. Real payments are disabled.</p>{notice&&<p role="status">{notice}</p>}{data&&<><h2>{data.balance} test credits</h2><p>{data.providers.stripe?'Approved parent tester · Stripe test checkout':'Purchases unavailable. Approved parent testers and configured sandbox only.'}</p><div className="live-purchase-grid">{data.packages.map(p=><button type="button" key={p.id} disabled={busy||!data.providers.stripe} onClick={()=>void buy(p)}>{p.points} credits · RM {(p.amountSen/100).toFixed(2)} test</button>)}</div><h3>Purchase history</h3>{data.orders.length?data.orders.map(o=><p key={o.id}>{o.credits} credits · {o.provider} · {o.status} · {new Date(o.created).toLocaleString()}</p>):<p>No purchases.</p>}</>}<button type="button" disabled={busy} onClick={()=>setRevision(n=>n+1)}>Refresh purchases</button></section>
}
