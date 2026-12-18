import {requestPersistentDemoStorage,watchDemoSnapshotCommit} from './demoStorageCoordination';
import {pilotMode,releaseAllows} from './releaseScope.ts';
import {Games} from './Games';
import {Calls} from './Calls';
import {LocalCalendar} from './LocalCalendar';
import {useEffect,useState,type FormEvent} from 'react';
import {createDemoWorkerClient,type DemoWorkerClient,type DemoResult} from './demoWorkerClient';
import {useDemoQuery} from './useDemoQuery';
import type {User} from './database';
import './style.css';
import {Wall} from './Wall';
import {GroupSettings,groupLabel} from './GroupSettings';
import {GroupAvatar,groupTitle} from './GroupAvatar';
import {Features} from './Features';
import {WorkspaceEditor} from './WorkspaceEditor';
import {educationLabel} from './educationContext';
import {categories,visible,draftKind,destinations,related,parentId} from './moduleCatalog';
import {navLabel,modulePaths} from './moduleNavigation';
import {ModulePreview} from './ModulePreview';
import {nicknameOptions} from './names';
import {countryOptions,savedCountry,saveCountry} from './countries';
import {languages,translate,translateRoles,savedLanguage,saveLanguage,type Language} from './i18n';

function LanguageSelect({lang,onChange}:{lang:Language;onChange:(lang:Language)=>void}){return <label className="language-select"><span>{translate(lang,'Language')}</span><select value={lang} onChange={e=>onChange(e.target.value as Language)}>{languages.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>}

function CountrySelect({lang,country,onChange}:{lang:Language;country:string;onChange:(country:string)=>void}){
 const options=countryOptions(lang);
 return <label className="language-select country-select"><span>{translate(lang,'Country / region')}</span><select value={country} onChange={e=>onChange(e.target.value)}>{options.map(({code,name})=><option key={code} value={code}>{name} ({code})</option>)}</select></label>;
}

export function DemoWorkspace(){
  const lang:Language='ms';
  const t=(key:string)=>translate(lang,key);
  const [worker,setWorker]=useState<DemoWorkerClient|null>(null);
  const [sampleUsers,setSampleUsers]=useState<DemoResult<'samples'>>();
  const [user,setUser]=useState<User|null>(null);
  const [storageChanged,setStorageChanged]=useState(false);
  const [storageStatus,setStorageStatus]=useState<string>();
  useEffect(()=>watchDemoSnapshotCommit(()=>setStorageChanged(true)),[]);
  useEffect(()=>{if(!user)document.documentElement.lang='ms'},[user]);
  const [error,setError]=useState('');
  const [startupAttempt,setStartupAttempt]=useState(0);
  const [normal,setNormal]=useState(false);
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const database=createDemoWorkerClient();
    let active=true;
    setWorker(database);
    let saved:string|null=null;
    try{saved=localStorage.getItem('schoolday.session.account')}catch{/* Local storage unavailable. */}
    void Promise.all([
      database.call('samples',{}),
      saved?database.call('accountSummary',{account:saved}):Promise.resolve(null),
    ]).then(([accounts,session])=>{
      if(!active)return;
      setSampleUsers(accounts);
      if(session)setUser(session.user);
      else if(saved)try{localStorage.removeItem('schoolday.session.account')}catch{/* Local storage unavailable. */}
    }).catch(()=>{if(active)setError('Unable to open the local database.')});
    return ()=>{active=false;database.dispose()};
  },[startupAttempt]);
  function remember(account:User){try{localStorage.setItem('schoolday.session.account',account.id)}catch{/* Session still works in memory. */}setUser(account)}
  function logout(){try{localStorage.removeItem('schoolday.session.account')}catch{/* Storage unavailable. */}setUser(null);setNormal(false);setEmail('');setPassword('');setError('')}
  async function signIn(e:FormEvent){
    e.preventDefault();if(!worker||!sampleUsers||busy)return;setBusy(true);setError('');
    try{const u=await worker.call('login',{email,password});if(u){remember(u);setPassword('')}else setError('Invalid email or password.')}
    catch{setError('Sign-in unavailable.')}finally{setBusy(false)}
  }
  if(user&&worker)return <>
    <aside aria-label={t('Local storage')}>
      {storageChanged&&<span role="status">{t('Local data changed in another tab.')} <button type="button" onClick={()=>window.location.reload()}>{t('Reload')}</button></span>}
      {storageStatus ? <span role="status">{t(storageStatus)}</span> : <button type="button" onClick={async()=>setStorageStatus(await requestPersistentDemoStorage()?'Persistent storage enabled.':'Persistent storage unavailable; local storage still works.')}>{t('Keep data on this device')}</button>}
    </aside>
    <Workspace key={user.id} worker={worker} user={user} logout={logout}/>
  </>;
  return <main className="login-screen"><section className="login-card">
    <div className="brand">schoolday</div><h1>{t("Sign in")}</h1>
    <label htmlFor="sample">{t("Sample user")}</label>
    <select id="sample" value="" disabled={!sampleUsers||busy} onChange={e=>{const u=sampleUsers?.find(p=>p.id===e.target.value);if(u){setError('');remember(u)}}}>
      <option value="">{t("Select sample user")}</option>{sampleUsers?.map(u=><option key={u.id} value={u.id}>{u.name} — {u.id==='kindergarten'?(lang==='ms'?'Tadika':'Kindergarten'):u.id==='postgraduate'?(lang==='ms'?'Pascasiswazah':'Postgraduate'):u.id==='lecturer'?(lang==='ms'?'Pensyarah':'Lecturer'):u.id==='university'?(lang==='ms'?'Pelajar universiti':'University student'):translateRoles(lang,u.roles)}</option>)}
    </select>
    <button className="primary" disabled={!sampleUsers||busy} onClick={()=>{setNormal(!normal);setError('')}}>{t(normal?'Hide login form':'Normal user login')}</button>
    {normal&&<form className="login-form" onSubmit={signIn}><label htmlFor="email">{t("Email")}</label><input id="email" type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/><label htmlFor="password">{t("Password")}</label><input id="password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/><button type="submit" disabled={busy}>{t("Login")}</button></form>}
    <small>{t("Local test accounts only. Do not enter real credentials.")}</small><small data-app-version>{appVersion}</small>{pilotMode&&<small role="status">First-release pilot · Fictional data only · No live message delivery or real points.</small>}{error&&<p role="alert">{t(error)}</p>}
    {!sampleUsers&&error&&<button type="button" onClick={()=>{setError('');setStartupAttempt(attempt=>attempt+1)}}>{t('Retry')}</button>}
  </section></main>;
}
const appVersion=(()=>{const declared=import.meta.env.VITE_SCHOOLDAY_VERSION;const source=import.meta.env.VITE_SCHOOLDAY_SOURCE_COMMIT;const expected=import.meta.env.VITE_SCHOOLDAY_VERSION_COMMIT;if(source&&(!/^[a-f0-9]{40}$/.test(source)||source!==expected||!/^0\.0\.[1-9]\d*$/.test(declared||'')))return /^[a-f0-9]{40}$/.test(source)?'Build '+source.slice(0,8):'Version unavailable';return 'v'+(declared||'0.0.1')})();
const wideWorkspaceQuery='(min-width: 768px) and (min-height: 480px)';
function Workspace({worker,user,logout}:{worker:DemoWorkerClient;user:User;logout:()=>void}){
  const [revision,setRevision]=useState(0);
  const workspace=useDemoQuery(worker,'workspace',{account:user.id},revision);
  const displayName=workspace.data?.nickname??user.name;
  const [nameError,setNameError]=useState('');
  const [lang,setLang]=useState<Language>(()=>savedLanguage(user.id));
  const [country,setCountry]=useState(()=>savedCountry(user.id));
  useEffect(()=>{document.documentElement.lang=lang==='zh'?'zh-Hans':lang;saveLanguage(lang,user.id)},[lang,user.id]);
  useEffect(()=>{saveCountry(country,user.id)},[country,user.id]);
  const t=(key:string)=>translate(lang,key);
  const spaces=(workspace.data?.chats??[]).filter(c=>releaseAllows('channel',c.id,pilotMode));
  const [selectedChannel,setSelected]=useState('');
  const selected=spaces.some(space=>space.id===selectedChannel)?selectedChannel:spaces[0]?.id??'';
  const [chatSearch,setChatSearch]=useState('');
  const searchLabel=({ms:'Cari perbualan',en:'Search chats',zh:'搜索聊天',ta:'அரட்டைகளைத் தேடு'})[lang];
  const chatRows=spaces.map(c=>({...c,label:groupTitle(c.id,t(c.title))}));
  const filteredChats=chatRows.filter(c=>[c.label,c.last?.[0]??''].some(v=>v.toLocaleLowerCase().includes(chatSearch.trim().toLocaleLowerCase())));
  const [opened,setOpened]=useState(()=>window.matchMedia(wideWorkspaceQuery).matches);
  useEffect(()=>{const mq=window.matchMedia(wideWorkspaceQuery);const changed=(event:MediaQueryListEvent)=>{if(event.matches){setOpened(true);setChoosing(false)}};mq.addEventListener('change',changed);return()=>mq.removeEventListener('change',changed)},[]);
  const [category,setCategory]=useState('Connect');
  const [choosing,setChoosing]=useState(false);
  useEffect(()=>{if(!choosing)return;const dismiss=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();setChoosing(false)}};window.addEventListener('keydown',dismiss);return()=>window.removeEventListener('keydown',dismiss)},[choosing]);
  const [moduleId,setModuleId]=useState('Chats');
  const [record,setRecord]=useState('');
  const [groupOpen,setGroupOpen]=useState(false);
  useEffect(()=>setGroupOpen(false),[selected,moduleId,category]);
  const age=workspace.data?.age??0;
  const minor=age<18;
  const contexts=workspace.data?.contexts??[];
  const [contextIndex,setContextIndex]=useState(0);
  const context=contexts[contextIndex]??['personal','Personal','Member'];
  const [level,institution,activeRole]=context;
  const staff=activeRole==='Teacher'||activeRole==='School Admin';
  const switchContext=(n:number)=>{setContextIndex(n);setCategory('Connect');setModuleId('Chats');setRecord('');setChoosing(false);setGroupOpen(false);setOpened(window.matchMedia(wideWorkspaceQuery).matches)};

  const module=visible(category,activeRole,minor,level,age).find(m=>m.id===moduleId)??visible(category,activeRole,minor,level,age)[0]!;
  const tab=module.id;
  const kind=draftKind(tab);
  const draftQuery=useDemoQuery(worker,'drafts',kind&&staff?{account:user.id,kind}:null,revision);
  const drafts=draftQuery.data??[];
  const picked=drafts.find(r=>r[0]===record);
  const [busy,setBusy]=useState(false);
  async function chooseNickname(value:string){if(busy)return;setBusy(true);setNameError('');try{await worker.call('saveNickname',{account:user.id,value});setRevision(v=>v+1)}catch{setNameError('Unable to save locally.')}finally{setBusy(false)}}
  function select(id:string){setCategory('Connect');setModuleId('Chats');setSelected(id);setOpened(true)}
  if(!workspace.data)return <main className="login-screen"><section className="login-card">
    <div className="brand">schoolday</div>
    <p role={workspace.error?'alert':'status'}>{t(workspace.error?'Unable to open the local database.':'Loading…')}</p>
    {workspace.error&&<button onClick={()=>setRevision(v=>v+1)}>{t('Reload')}</button>}
    <button onClick={logout}>{t('Sign out')}</button>
  </section></main>;
  return <main className={opened?'app chat-open':'app'}>
    <aside className="sidebar"><header className="pane-header"><div className="brand">schoolday</div><button className="quiet mobile-modules" disabled={busy} onClick={()=>setChoosing(v=>!v)} aria-expanded={choosing}>{educationLabel(tab,level,lang,navLabel(tab,lang))} ▾</button><button className="quiet account-shortcut" disabled={busy} title={displayName} aria-label={t("Profile")} onClick={()=>{setCategory("Me");setModuleId("Profile");setRecord("");setChoosing(false);setOpened(true)}}><span className="account-initials">{displayName.split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase()}</span></button></header>
    <div className={"module-nav"+(choosing?" picker-open":"")} data-revision={revision}><div className="record-list"><div className="education-context">{contexts.length>1?<select aria-label="Active education workspace" value={contextIndex} onChange={e=>switchContext(Number(e.target.value))} disabled={busy}>{contexts.map((r,n)=><option key={n} value={n}>{r[1]} · {translateRoles(lang,r[2])}</option>)}</select>:<small>{institution} · {translateRoles(lang,activeRole)}</small>}</div>{related(category,activeRole,minor,tab,level,age).length>1&&<nav className="context-tools" aria-label="Related functions">{related(category,activeRole,minor,tab,level,age).map(m=><button key={m.id} data-context={m.id} aria-current={tab===m.id?'page':undefined} className={m.status==='local'?'':'unfinished-module'} disabled={busy} onClick={()=>{setModuleId(m.id);setRecord('');setOpened(window.matchMedia(wideWorkspaceQuery).matches)}}>{t(m.title)}</button>)}</nav>}{tab!=='Chats'&&<div className={'module-heading '+(module.status!=='local'?'unfinished':'')}><strong>{t(module.title)}</strong>{module.status!=='local'&&<small>{module.status==='partial'?'Partially implemented':'Not implemented'}</small>}</div>}
    {tab==='Chats'?<><div className="chat-list-head"><div className="chat-list-title"><h1>{navLabel('Chats',lang)}</h1><span>{spaces.length}</span></div><label className="chat-search"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><input type="search" aria-label={searchLabel} placeholder={searchLabel} value={chatSearch} onChange={e=>setChatSearch(e.target.value)}/>{chatSearch&&<button aria-label={t('Clear')} onClick={()=>setChatSearch('')}>×</button>}</label></div><div className="conversation-list">{filteredChats.map(c=><button key={c.id} data-channel={c.id} className={'chat-item '+(selected===c.id?'selected':'')} aria-pressed={selected===c.id} disabled={busy} onClick={()=>select(c.id)}><GroupAvatar channel={c.id} title={c.label} size={48}/><span className="chat-label"><span className="chat-row-title"><strong>{c.label}</strong>{c.last&&<time dateTime={new Date(Number(c.last[1])).toISOString()}>{new Date(Number(c.last[1])).toLocaleTimeString(lang,{hour:'2-digit',minute:'2-digit'})}</time>}</span><small>{c.last?.[0]||t('No saved messages')}</small></span><span className="chevron">›</span></button>)}{!filteredChats.length&&<p className="empty-preview">{t('No records available.')}</p>}</div></>:<>{kind&&staff?<><button className="chat-item" disabled={busy} onClick={()=>{setRecord('');setOpened(true)}}>+ {t('Create draft')}</button>{drafts.map(r=><button key={r[0]} className={'chat-item record-preview '+(record===r[0]?'selected':'')} disabled={busy} onClick={()=>{setRecord(r[0]);setOpened(true)}}><span className="chat-label"><strong>{r[1]}</strong><small>{r[2]}</small><small>{t('Draft only · Not published')}</small></span></button>)}{!drafts.length&&<p className="empty-preview">{t('No drafts yet')}</p>}</>:module.records.length?module.records.map(r=><button key={r} className={'chat-item '+(record===r?'selected':'')} disabled={busy} onClick={()=>{setRecord(r);setOpened(true)}}><span className="chat-label"><strong>{r}</strong><small>Sample preview</small></span></button>):<button className="chat-item" disabled={busy} onClick={()=>setOpened(true)}>{t(module.title)} ›</button>}</>}
    </div>{choosing&&<section className="mobile-module-sheet" aria-labelledby="module-sheet-title"><div className="module-sheet-body"><div className="sheet-heading"><h2 id="module-sheet-title">{navLabel(category,lang)}</h2><button className="quiet sheet-close" aria-label={t("Close")} onClick={()=>setChoosing(false)}>×</button></div><nav className="module-list" aria-label="Modules" key={category}>{destinations(category,activeRole,minor,level,age).map(m=><button key={m.id} data-module={m.id} aria-label={m.title+(m.status==='local'?'':m.status==='partial'?' · Partially implemented':' · Not implemented')} title={m.title} aria-current={parentId(tab)===m.id?'page':undefined} className={m.status==='local'?'':'unfinished-module'} disabled={busy} onClick={()=>{setModuleId(m.id);setRecord('');setChoosing(false);setOpened(window.matchMedia(wideWorkspaceQuery).matches)}}><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={modulePaths[m.id]}/></svg><span>{educationLabel(m.id,level,lang,navLabel(m.id,lang))}</span>{parentId(tab)===m.id?<span className="module-check" aria-hidden="true">✓</span>:<span className="module-chevron" aria-hidden="true">›</span>}</button>)}</nav></div></section> }</div><nav className="footer-nav" aria-label={t("Main navigation")}>{categories.map((name,index)=><button key={name} aria-current={category===name?'page':undefined} disabled={busy} onClick={()=>{const wide=window.matchMedia(wideWorkspaceQuery).matches;if(name===category&&!wide){setChoosing(v=>!v);return}setCategory(name);setModuleId(destinations(name,activeRole,minor,level,age)[0]!.id);setRecord('');setChoosing(!wide);setOpened(wide)}}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{[<path key="chat" d="M20 11a8 8 0 0 1-8 8H4l2-4a8 8 0 1 1 14-4Z"/>,<path key="learn" d="m2 8 10-5 10 5-10 5-10-5Zm4 2v7q6 4 12 0v-7"/>,<path key="campus" d="M3 21h18M5 21V9l7-5 7 5v12M10 21v-5h4v5"/>,<g key="award"><circle cx="12" cy="9" r="6"/><path d="m8 14-2 7 6-3 6 3-2-7"/></g>,<g key="me"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></g>][index]}</svg><span>{navLabel(name,lang)}</span></button>)}</nav></aside>
    <section aria-label="Workspace detail" className={'chat-panel '+(module.status!=='local'?'unfinished-workspace':'')}><header className="pane-header wide-workspace-header"><div className="workspace-heading group-title-row">{tab==='Chats'&&<GroupAvatar channel={selected} title={groupTitle(selected,t(spaces.find(c=>c.id===selected)?.title??"Chats"))} size={36}/>}<div className="group-title-text"><h2>{tab==='Chats'?groupTitle(selected,t(spaces.find(c=>c.id===selected)?.title??'Chats')):t(module.title)}</h2>{tab==='Chats'&&<small>{t("Local only")}</small>}</div></div><nav className="workspace-tools" aria-label="Workspace modules" key={category}>{destinations(category,activeRole,minor,level,age).map(m=><button key={m.id} data-module={m.id} aria-label={m.title+(m.status==='local'?'':m.status==='partial'?' · Partially implemented':' · Not implemented')} title={m.title} aria-current={parentId(tab)===m.id?'page':undefined} className={m.status==='local'?'':'unfinished-module'} disabled={busy} onClick={()=>{setModuleId(m.id);setRecord('');setChoosing(false);setOpened(window.matchMedia(wideWorkspaceQuery).matches)}}><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={modulePaths[m.id]}/></svg><span>{educationLabel(m.id,level,lang,navLabel(m.id,lang))}</span></button>)}</nav>{tab==='Chats'&&age>6&&<button className="quiet group-settings-toggle" disabled={busy||!selected} aria-label={groupLabel(lang)} title={groupLabel(lang)} aria-pressed={groupOpen} onClick={()=>setGroupOpen(v=>!v)}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3L15 6L19 6L21 10L19 14L19 18L15 21L12 19L9 21L5 18L5 14L3 10L5 6L9 6ZM12 9A3 3 0 1 0 12 15A3 3 0 1 0 12 9Z"/></svg></button>}</header>{tab==='Chats'?<><header className="compact-detail-header"><div className="group-title-row"><GroupAvatar channel={selected} title={groupTitle(selected,t(spaces.find(c=>c.id===selected)?.title??"Chats"))} size={36}/><div className="group-title-text"><h2>{groupTitle(selected,t(spaces.find(c=>c.id===selected)?.title??'Chats'))}</h2><small>{t("Local only")}</small></div></div><div className="actions">{age>6&&<button className="quiet group-settings-toggle" disabled={busy||!selected} aria-label={groupLabel(lang)} title={groupLabel(lang)} aria-pressed={groupOpen} onClick={()=>setGroupOpen(v=>!v)}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3L15 6L19 6L21 10L19 14L19 18L15 21L12 19L9 21L5 18L5 14L3 10L5 6L9 6ZM12 9A3 3 0 1 0 12 15A3 3 0 1 0 12 9Z"/></svg></button>}<button className="quiet back" disabled={busy} onClick={()=>{if(groupOpen)setGroupOpen(false);else setOpened(false)}}>{t("Back")}</button></div></header>
    {selected&&<><div className="group-chat-content" hidden={groupOpen}><Wall key={selected} worker={worker} user={user} channel={selected} lang={lang} busy={busy} setBusy={setBusy} onChange={()=>setRevision(v=>v+1)}/></div>{groupOpen&&<GroupSettings key={selected} worker={worker} user={user} channel={selected} title={groupTitle(selected,t(spaces.find(c=>c.id===selected)?.title??"Chats"))} lang={lang} onClose={()=>setGroupOpen(false)}/>}</>}</>:<><header className="compact-detail-header"><h2>{t(module.title)}</h2><button className="quiet back" disabled={busy} onClick={()=>setOpened(false)}>{t('Back')}</button></header><div className="workspace-content">{module.status!=='local'&&<p className="module-status">{module.status==='partial'?'Partially implemented':'Not implemented'}</p>}{kind&&staff?(picked?<section className="feature-card"><h2>{picked[1]}</h2><p className="draft-detail">{picked[2]}</p><small>{t('Draft only · Not published')}</small><button onClick={()=>setRecord('')}>{t('Create draft')}</button></section>:<WorkspaceEditor key={tab} worker={worker} user={user} kind={kind} lang={lang} busy={busy} setBusy={setBusy} onSaved={()=>setRevision(v=>v+1)}/>):tab==='Games'?<Games key={user.id+activeRole} adult={Number.isFinite(age)&&!minor}/>:tab==='Calls'?<Calls key={user.id+activeRole} adult={Number.isFinite(age)&&!minor}/>:tab==='Calendar'?<LocalCalendar key={user.id+activeRole} worker={worker} user={user} role={activeRole}/>:tab==='Profile'?<div className="profile-settings"><section className="profile-hero"><span className="profile-initials">{displayName.split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase()}</span><div><h1>{displayName}</h1><p>{user.name}</p><small>{translateRoles(lang,user.roles)}</small></div><div className="profile-balance"><strong>{workspace.data.points}</strong><small>{t('Points')}</small></div></section><details className="profile-disclosure" open><summary>{t('Personal information')}</summary><div className="profile-fields"><label>{t("Full name")}</label><strong>{user.name}</strong><p>{user.email}</p><label className="language-select"><span>{t("Nickname")}</span><select value={displayName} disabled={busy} onChange={e=>void chooseNickname(e.target.value)}>{nicknameOptions(user.name).map(option=><option key={option} value={option}>{option}</option>)}</select></label><small>{t("Choose one or two parts of your full name.")}</small>{nameError&&<p role="alert">{t(nameError)}</p>}</div></details><details className="profile-disclosure"><summary>{t('Language')} · {t('Country / region')}</summary><div className="profile-fields"><LanguageSelect lang={lang} onChange={setLang}/><CountrySelect lang={lang} country={country} onChange={setCountry}/></div></details><Features worker={worker} user={user} busy={busy} setBusy={setBusy} screen="Profile" onChanged={()=>setRevision(v=>v+1)}/><div className="profile-end">{!minor&&<a href="https://github.com/aidilazharo/schoolday/issues/new?template=bug.yml" target="_blank" rel="noopener noreferrer">Report a technical issue (public · fictional data only)</a>}<small data-app-version>{appVersion}</small><button disabled={busy} onClick={logout}>{t("Logout")}</button></div></div>:tab==='FamilyControls'?<Features key={"Family"+activeRole} worker={worker} user={user} busy={busy} setBusy={setBusy} screen="Family" guardianContext={activeRole==='Parent'}/>:tab==='Rewards'||(tab==='Quiz'&&activeRole==='Student')?<Features key={tab} worker={worker} user={user} busy={busy} setBusy={setBusy} screen={tab} guardianContext={activeRole==='Parent'}/>:<ModulePreview key={tab+record} module={module} worker={worker} user={user} record={record}/>}</div></>}</section>

  </main>;
}
