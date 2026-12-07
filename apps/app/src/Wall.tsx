import {pilotMode,releaseAllows} from './releaseScope.ts';
import {Fragment,useState,useRef,useEffect} from 'react';
import type {Database} from 'sql.js';
import {feed,wallAction,spaceMessages,featureRows,points,type User} from './database';
import {translate,type Language} from './i18n';
export function Wall({db,user,channel,lang,busy,setBusy,onChange}:{db:Database;user:User;channel:string;lang:Language;busy:boolean;setBusy:(v:boolean)=>void;onChange?:()=>void}){
 const t=(s:string)=>translate(lang,s);
 const [posts,setPosts]=useState(()=>feed(db,user,channel));
 const [drafts]=useState(()=>spaceMessages(db,user,channel));
 const [text,setText]=useState('');
 const [expanded,setExpanded]=useState<Record<string,boolean>>({});
 const [comments,setComments]=useState<Record<string,string>>({});
 const [error,setError]=useState(''),[votePost,setVotePost]=useState(''),[reason,setReason]=useState(''),[notice,setNotice]=useState('');
 const support=channel.startsWith('support-');const ban=featureRows(db,'SELECT ends_at FROM active_group_bans WHERE channel_id=? AND target=?',[channel,user.id])[0]?.[0];
 const balance=points(db,user);const eligibleAge=Number(featureRows(db,'SELECT age FROM demographics WHERE user_id=?',[user.id])[0]?.[0]??0)>=7;
 const end=useRef<HTMLDivElement>(null);
 useEffect(()=>{const feed=end.current?.parentElement;if(feed)feed.scrollTop=feed.scrollHeight},[posts.length,drafts.length]);
 const items=[...posts.map(p=>({kind:'post' as const,id:'p:'+p.id,time:p.createdAt,p})),...drafts.map(m=>({kind:'draft' as const,id:'m:'+m.id,time:m.createdAt,m}))].sort((a,b)=>a.time-b.time||a.id.localeCompare(b.id));
 const time=(ms:number)=>new Date(ms).toLocaleTimeString(lang,{hour:'2-digit',minute:'2-digit'});
 const day=(ms:number)=>new Date(ms).toLocaleDateString(lang,{day:'numeric',month:'short',year:'numeric'});
 async function act(action:'post'|'comment'|'like'|'accept'|'ban',body:string,id=''){
  if(busy||!releaseAllows('wallAction',action,pilotMode))return;setBusy(true);setError('');setNotice('');
  try{await wallAction(db,user,channel,action,body,id);setPosts(feed(db,user,channel));onChange?.();if(action==='post')setText('');if(action==='ban'){setVotePost('');setReason('');setNotice('Vote recorded locally. Five eligible votes activate the ban.')}if(action==='accept')setNotice('Accepted answer rewarded with 1 point.');if(action==='comment')setComments(old=>({...old,[id]:''}))}
  catch(e){setError(e instanceof Error?e.message:t('Unable to save locally.'))}finally{setBusy(false)}
 }
 return <>{support&&<div className="community-banner"><strong>Institution support</strong><small>Ask: 1 point · Accepted answer: +1 point · Balance: {balance}</small></div>}{ban&&<div role="status" className="community-banner">Posting restricted until {new Date(Number(ban)).toLocaleString()}</div>}{notice&&<div role="status" className="community-banner">{notice}</div>}<section className="wall-feed unified-feed">
 {error&&<p role="alert">{error}</p>}
 {!items.length&&<p className="wall-empty">{t('No saved messages')}</p>}
 {items.map((item,index)=><Fragment key={item.id}>{(index===0||day(items[index-1].time)!==day(item.time))&&<div className="timeline-date">{day(item.time)}</div>}{item.kind==='draft'?<div key={item.id} className="timeline-message own"><div className="message-bubble"><div>{item.m.body}</div><small>{time(item.time)} · {t('Saved locally · Not sent')}</small></div></div>:renderMessage(item.p)}</Fragment>)}
 <div ref={end}/>
 </section>
 <div className="timeline-composer"><form onSubmit={e=>{e.preventDefault();void act('post',text)}}><textarea aria-label={t('Message')} placeholder={support?'Ask a question · 1 point':t('Message')} disabled={!!ban} rows={1} maxLength={2000} value={text} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();if(text.trim()&&!busy)void act('post',text)}}}/><button disabled={busy||!!ban||!text.trim()||(support&&balance<1)} aria-label={t('Send')} title={t('Send')}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 11 18-8-8 18-2-8-8-2Z"/><path d="m11 13 10-10"/></svg></button></form></div></>;
 function renderMessage(p:typeof posts[number]){
  const own=p.authorId===user.id,open=!!expanded[p.id],long=p.body.length>180||p.body.includes('\n');
  const accepted=support?featureRows(db,'SELECT comment_id FROM support_acceptance WHERE post_id=?',[p.id])[0]?.[0]:undefined;
  const count=featureRows(db,'SELECT count(DISTINCT voter) FROM eligible_ban_votes WHERE channel_id=? AND target=? AND round=1+COALESCE((SELECT MAX(round) FROM group_bans WHERE channel_id=? AND target=?),0)',[channel,p.authorId,channel,p.authorId])[0]?.[0]??'0';
  return <div className={'timeline-message '+(own?'own':'other')} key={p.id}><div className={'message-bubble social-message '+(long||open?'expanded-message':'')}>
   {!own&&<strong>{p.nickname||p.name}</strong>}<div className="message-body">{p.body}</div><small>{time(p.createdAt)} <span title={t('Local only')} aria-label={t('Local only')}>◷</span></small>
   <div className="message-actions"><button type="button" aria-pressed={!!p.liked} aria-label={t('Like')} title='First like transfers 1 point; unlike does not refund' disabled={busy||!!ban||own||(!p.liked&&balance<1)} onClick={()=>void act('like','',p.id)}>{p.liked?'♥':'♡'} {p.likes||''}</button><button type="button" aria-label={t("Comments")+" ("+p.comments.length+")"} aria-expanded={open} onClick={()=>setExpanded(old=>({...old,[p.id]:!open}))}><span aria-hidden="true">▢</span> {p.comments.length||''} {open?'▴':'▾'}</button>{releaseAllows('wallAction','ban',pilotMode)&&!support&&eligibleAge&&channel!=='family'&&!own&&!ban&&<button type='button' title='Vote to ban' aria-label='Vote to ban' onClick={()=>setVotePost(votePost===p.id?'':p.id)}>⚑ {count}/5</button>}</div>{votePost===p.id&&<div className='message-thread'><small>Five eligible members; 1 point each only if a ban activates. Votes expire after 24 hours.</small><input aria-label='Reason for ban vote' value={reason} onChange={e=>setReason(e.target.value)} maxLength={500}/><button disabled={busy||balance<1||reason.trim().length<3} onClick={()=>void act('ban',reason,p.id)}>Confirm ban vote</button></div>}{support&&<small>{accepted?'Answered':'Awaiting accepted answer'}</small>}
   {open&&<div className="message-thread">{p.comments.map(c=><div className="wall-comment" key={c.id}><strong>{c.nickname||c.name}</strong><div>{c.body}</div>{support&&(accepted===c.id?<strong>✓ Accepted answer · +1 point</strong>:own&&!accepted&&c.authorId!==user.id&&<button disabled={busy} onClick={()=>void act('accept',c.id,p.id)}>Accept answer · 1 point</button>)}</div>)}<form className="wall-reply" onSubmit={e=>{e.preventDefault();void act('comment',comments[p.id]??'',p.id)}}><input aria-label={t('Comment')} placeholder={support?'Answer':t('Comment')} disabled={!!ban} maxLength={500} value={comments[p.id]??''} onChange={e=>setComments(old=>({...old,[p.id]:e.target.value}))}/><button disabled={busy||!!ban||!comments[p.id]?.trim()}>{t('Send')}</button></form></div>}
  </div></div>
 }
}
