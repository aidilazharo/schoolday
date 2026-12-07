import {useEffect,useState} from 'react';
type View={balance:number;checkoutEnabled:boolean;mode:string;packages:{id:string;points:number;amountSen:number}[];actions:{id:string;title:string;points:number;status:string}[];free:string[];history:{kind:string;delta:number;created:number}[]};
export function Wallet({token,request}:{token:string;request:<T>(path:string,body?:object,token?:string)=>Promise<T>}){
 const [value,setValue]=useState<View|null>(null),[status,setStatus]=useState(''),[busy,setBusy]=useState(false);
 async function refresh(){try{setValue(await request<View>('/v1/wallet',undefined,token));setStatus('')}catch{setStatus('Points service is unavailable. Messaging remains free.')}}
 useEffect(()=>{void refresh()},[token]);
 async function purchase(id:string){
   if(busy)return;setBusy(true);setStatus('');
   try{const result=await request<{url:string}>('/v1/wallet/stripe/checkout',{packageId:id},token);const u=new URL(result.url);if(u.protocol!=='https:'||u.hostname!=='checkout.stripe.com')throw Error('Invalid checkout URL');window.location.assign(u.href)}
   catch(e){setStatus(e instanceof Error?e.message:'Checkout unavailable');setBusy(false)}
 }
 return <details className="live-card"><summary><strong>Points wallet {value?'· '+value.balance+' points':''}</strong></summary><p>Basic messaging, education and safety features stay free. No cash-out or transfers.</p>
 <button type="button" onClick={()=>void refresh()} disabled={busy}>Refresh balance</button>{status&&<p role="status">{status}</p>}
 {value&&<><h3>Buy points</h3><p>{value.checkoutEnabled?'Stripe test checkout — no real money.':'Purchases disabled. Approved parent testers only.'}</p>
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(120px,1fr))',gap:8}}>{value.packages.map(p=><button type="button" key={p.id} disabled={!value.checkoutEnabled||busy} onClick={()=>void purchase(p.id)}>{p.points} points · RM{(p.amountSen/100).toFixed(2)}</button>)}</div>
 <h3>Planned optional extras</h3><p>These prices are informational until the corresponding feature is available. No points are deducted yet.</p><ul>{value.actions.map(a=><li key={a.id}>{a.title} — {a.points?a.points+' points':'Free'}</li>)}</ul>
 <h3>Always free</h3><ul>{value.free.map(s=><li key={s}>{s}</li>)}</ul>
 <h3>Recent verified activity</h3>{value.history.length?value.history.map((h,i)=><p key={i}>{h.kind}: {h.delta>0?'+':''}{h.delta} points · {new Date(h.created).toLocaleDateString()}</p>):<p>No transactions yet.</p>}</>}
 </details>;
}
