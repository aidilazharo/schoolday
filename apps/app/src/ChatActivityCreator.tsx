import {useEffect,useRef,useState} from 'react';
import {eventCalendar} from './eventCalendar';
export const attachmentItems=[
 {name:'Photos',color:'#1689ff',path:'M3 4h18v16H3z M4 16l5-5 4 4 3-3 4 4 M15 8h1',paid:true},
 {name:'Camera',color:'#444b50',path:'M3 6h4l2-3h6l2 3h4v15H3z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',paid:true},
 {name:'Location',color:'#00ab84',path:'M12 22s8-8 8-14A8 8 0 0 0 4 8c0 6 8 14 8 14z M12 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6'},
 {name:'Contact',color:'#71818b',path:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6 M5 19c0-7 14-7 14 0'},
 {name:'Documents',color:'#00a7e8',path:'M5 2h9l5 5v15H5z M14 2v6h5 M8 13h8 M8 17h8'},
 {name:'Poll',color:'#f4ad24',path:'M4 5h16 M4 12h11 M4 19h7'},
 {name:'Event',color:'#e83c54',path:'M3 5h18v16H3z M7 2v6 M17 2v6 M3 10h18 M7 14h1 M12 14h1 M17 14h1 M7 18h1 M12 18h1'},
 {name:'Quiz',color:'#8055bd',path:'M5 3h14v18H5z M9 8a3 3 0 1 1 4 3c-1 1-1 2-1 3 M12 18h.01'},
 {name:'Videos',color:'#1689ff',path:'M3 5h13v14H3z M16 10l5-4v12l-5-4',paid:true}
];
const localDate=(d:Date)=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
function eventMinute(value:string):Date|null{
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return null;
 const date=new Date(value);
 // Date normalizes missing local minutes (such as a spring-forward gap).
 // Only use instants that round-trip to the minute actually entered.
 return Number.isFinite(date.getTime())&&localDate(date)===value?date:null;
}
function suggestedEventEnd(start:Date|null):string{
 if(!start)return '';
 const target=start.getTime()+3600000,value=localDate(new Date(target));
 return eventMinute(value)?.getTime()===target?value:'';
}
function eventZone(date:Date):string{
 const offset=-date.getTimezoneOffset(),minutes=Math.abs(offset);
 const pad=(n:number)=>String(n).padStart(2,'0');
 return Intl.DateTimeFormat().resolvedOptions().timeZone+' (UTC'+(offset<0?'-':'+')+pad(Math.floor(minutes/60))+':'+pad(minutes%60)+')';
}
const eventExpiryError='Choose an event start time in the future.';
const pollExpiryError='Choose a poll closing time in the future.';
const eventStamp=(date:Date)=>date.toLocaleString()+' · '+eventZone(date);
export function ChatActivityCreator({kind,onClose,onDraft,onPoll}:{kind:'Poll'|'Event';onClose:()=>void;onDraft:(text:string)=>void;onPoll?:(payload:object)=>Promise<void>}){
 const dialog=useRef<HTMLDialogElement>(null);const pollId=useRef(crypto.randomUUID());const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const pollAttempt=useRef<Readonly<{id:string;question:string;options:readonly string[];multiple:boolean;anonymous:boolean;ends:number|null}>|null>(null);
 const pollSending=useRef(false);
 const [question,setQuestion]=useState(''),[options,setOptions]=useState(['','']),[multiple,setMultiple]=useState(true),[anonymous,setAnonymous]=useState(false),[endPoll,setEndPoll]=useState(false);
 const explicitEventEnd=useRef(false),calendarUid=useRef<string|null>(null);
 const [calendarError,setCalendarError]=useState('');
 const [title,setTitle]=useState(''),[description,setDescription]=useState(''),[location,setLocation]=useState(''),[start,setStart]=useState(()=>localDate(new Date(Date.now()+3600000))),[end,setEnd]=useState(()=>localDate(new Date(Date.now()+7200000))),[includeEnd,setIncludeEnd]=useState(false),[reminder,setReminder]=useState('1 day before');
 useEffect(()=>{dialog.current?.showModal()},[]);
 useEffect(()=>setCalendarError(''),[title,description,location,start,end,includeEnd]);
 const clean=options.map(x=>x.trim()).filter(Boolean),distinct=new Set(clean.map(x=>x.toLowerCase())).size===clean.length;
 const pollEnd=kind==='Poll'&&endPoll?eventMinute(end):null;
 const pollEndValid=!!pollEnd&&pollEnd.getTime()>Date.now();
 const startDate=kind==='Event'?eventMinute(start):null,endDate=kind==='Event'&&includeEnd?eventMinute(end):null;
 const valid=kind==='Poll'?!!question.trim()&&clean.length>=2&&distinct&&(!endPoll||pollEndValid):
  !!title.trim()&&!!startDate&&startDate.getTime()>Date.now()&&(!includeEnd||!!endDate&&endDate.getTime()>startDate.getTime());
 async function submit(){
  if(kind==='Poll'){
   if(pollSending.current||(!pollAttempt.current&&!valid))return;
   if(!onPoll){setError('Live polls unavailable.');return;}
   if(!pollAttempt.current){
    if(endPoll&&(!pollEnd||pollEnd.getTime()<=Date.now())){setError(pollExpiryError);return;}
    pollAttempt.current=Object.freeze({id:pollId.current,question:question.trim(),options:Object.freeze([...clean]),multiple,anonymous,ends:pollEnd?.getTime()??null});
   }
   pollSending.current=true;setBusy(true);setError('');
   try{await onPoll(pollAttempt.current);pollAttempt.current=null;}
   catch{setError('Poll not confirmed. Retry the original poll, or close and check the chat.');}
   finally{pollSending.current=false;setBusy(false);}
   return;
  }
  if(!valid||busy)return;
  if(!startDate||startDate.getTime()<=Date.now()){setError(eventExpiryError);return;}
  const text=['Event draft: '+title.trim(),description.trim(),'Starts: '+eventStamp(startDate),...(endDate?['Ends: '+eventStamp(endDate)]:[]),...(location.trim()?['Location: '+location.trim()]:[]),'Requested reminder (not scheduled): '+reminder].filter(Boolean).join('\n');if(new TextEncoder().encode(text).length<=4096)onDraft(text)}
 function downloadCalendar(){
  setCalendarError('');
  const createdAt=new Date();
  if(!startDate||startDate.getTime()<=createdAt.getTime()){setCalendarError(eventExpiryError);return;}
  if(!valid)return;
  let url:string|undefined,anchor:HTMLAnchorElement|undefined;
  try{
   calendarUid.current??=crypto.randomUUID();
   const contents=eventCalendar({title,description,location,start:startDate,end:endDate,createdAt,uid:calendarUid.current});
   url=URL.createObjectURL(new Blob([contents],{type:'text/calendar;charset=utf-8'}));
   anchor=document.createElement('a');
   anchor.href=url;
   anchor.download='schoolday-event.ics';
   anchor.hidden=true;
   dialog.current?.append(anchor);
   anchor.click();
  }catch{setCalendarError('Could not download the calendar file. Try again.');}
  finally{
   anchor?.remove();
   if(url){const usedUrl=url;window.setTimeout(()=>URL.revokeObjectURL(usedUrl),1000);}
  }
 }
 return <dialog ref={dialog} className="schoolday-activity-dialog" onCancel={e=>{e.preventDefault();onClose()}} aria-labelledby="schoolday-creator-title"><div className="schoolday-activity-header"><button type="button" aria-label="Close" onClick={onClose}>×</button><strong id="schoolday-creator-title">Create {kind.toLowerCase()}</strong><button type="button" disabled={busy||(!valid&&(kind!=='Poll'||!pollAttempt.current))} onClick={()=>void submit()}>{kind==='Poll'?(pollAttempt.current&&!busy?'Retry original poll':'Publish poll'):'Add draft'}</button></div><div className="schoolday-activity-body"><p className="schoolday-activity-note">{kind==='Poll'?'Free · Options are fixed after publishing.':'Free · Event draft only. Reminders and RSVP are not active yet.'}</p>{error&&<p role="alert">{error}</p>}{kind==='Poll'?<fieldset disabled={busy||!!pollAttempt.current} style={{display:'contents'}}><label>Question<input value={question} maxLength={200} placeholder="Ask question" onChange={e=>setQuestion(e.target.value)}/></label><div className="schoolday-activity-label">Options</div><section>{options.map((v,n)=><div key={n} className="schoolday-option-row"><input aria-label={'Option '+(n+1)} placeholder="Add" value={v} maxLength={100} onChange={e=>setOptions(old=>old.map((x,j)=>j===n?e.target.value:x))}/>{options.length>2&&<button type="button" aria-label={'Remove option '+(n+1)} onClick={()=>setOptions(old=>old.filter((_,j)=>j!==n))}>×</button>}</div>)}<button type="button" disabled={options.length>=12} onClick={()=>setOptions(old=>[...old,''])}>+ Add option</button></section><section><label className="schoolday-toggle">Allow multiple answers<input type="checkbox" role="switch" checked={multiple} onChange={e=>setMultiple(e.target.checked)}/></label><label className="schoolday-toggle">Anonymous voting<input type="checkbox" role="switch" checked={anonymous} onChange={e=>setAnonymous(e.target.checked)}/></label><small>{anonymous?'Voter names and avatars stay private.':'Voters’ names and avatars will be visible to room members.'}</small></section><section><label className="schoolday-toggle">Set end time<input type="checkbox" role="switch" checked={endPoll} onChange={e=>{setEndPoll(e.target.checked);setError(old=>old===pollExpiryError?'':old)}}/></label>{endPoll&&<><input aria-label="Poll end time" type="datetime-local" value={end} aria-invalid={!!end&&!pollEndValid} aria-describedby="poll-end-zone" onChange={e=>{setEnd(e.target.value);setError(old=>old===pollExpiryError?'':old)}}/><small id="poll-end-zone">{!pollEnd?(end?'That closing time does not exist in your time zone. Choose another time.':'Choose a closing time.'):!pollEndValid?'Choose a closing time in the future.':'Time zone: '+eventZone(pollEnd)}</small></>}</section></fieldset>:<><div className="schoolday-event-banner" aria-hidden="true"><svg viewBox="0 0 260 100"><rect x="89" y="12" width="82" height="76" rx="12" fill="#fff" stroke="#16805b" strokeWidth="3"/><path d="M89 35h82M106 5v18M154 5v18" stroke="#16805b" strokeWidth="5" strokeLinecap="round"/><path d="m115 59 11 11 22-25" fill="none" stroke="#16805b" strokeWidth="5" strokeLinecap="round"/></svg></div><section><input aria-label="Event name" placeholder="Event name" value={title} maxLength={160} onChange={e=>setTitle(e.target.value)}/><textarea aria-label="Description" placeholder="Add description (optional)" value={description} maxLength={800} onChange={e=>setDescription(e.target.value)}/></section><section><label>Starts<input type="datetime-local" value={start} onChange={e=>{setStart(e.target.value);setError(old=>old===eventExpiryError?'':old)}} aria-invalid={!!start&&!startDate} aria-describedby="event-start-zone"/></label><small id="event-start-zone">{startDate?'Time zone: '+eventZone(startDate):start?'That start time does not exist in your time zone. Choose another time.':'Choose a start time.'}</small><label className="schoolday-toggle">Include end time<input type="checkbox" role="switch" checked={includeEnd} onChange={e=>{const enabled=e.target.checked;setIncludeEnd(enabled);if(enabled&&!explicitEventEnd.current)setEnd(suggestedEventEnd(startDate))}}/></label>{includeEnd&&<><label>Ends<input type="datetime-local" value={end} onChange={e=>{explicitEventEnd.current=true;setEnd(e.target.value)}} aria-invalid={!!end&&(!endDate||!!startDate&&endDate.getTime()<=startDate.getTime())} aria-describedby="event-end-zone"/></label><small id="event-end-zone">{!endDate?(end?'That end time does not exist in your time zone. Choose another time.':'Choose an end time.'):startDate&&endDate.getTime()<=startDate.getTime()?'Choose an end time after the start.':'Time zone: '+eventZone(endDate)}</small></>}</section><section><input aria-label="Location" placeholder="Add location (optional)" value={location} maxLength={200} onChange={e=>setLocation(e.target.value)}/><label className="schoolday-toggle">Schoolday call link<input type="checkbox" disabled/></label><small>Calls are not available yet.</small></section><section><label>Reminder<select value={reminder} onChange={e=>setReminder(e.target.value)}>{['None','At event time','15 minutes before','1 hour before','1 day before'].map(x=><option key={x}>{x}</option>)}</select></label><small>Reminder preference only; no notification scheduled.</small></section><section>Host · You</section><section><button type="button" disabled={!valid} onClick={downloadCalendar}>Download calendar file</button><small>Downloads a local .ics file only. No calendar sign-in, invitations or reminders.</small>{calendarError&&<p role="alert">{calendarError}</p>}</section></>}</div></dialog>
}

export type RoomQuizQuestion={id:string;subject:string;question:string;options:string[]};
export function ChatQuizCreator({onClose,onPublish,loadBank}:{onClose:()=>void;onPublish:(payload:object)=>Promise<void>;loadBank:()=>Promise<RoomQuizQuestion[]>}){
 const dialog=useRef<HTMLDialogElement>(null),id=useRef(crypto.randomUUID());
 const [mode,setMode]=useState<'existing'|'custom'>('existing'),[bank,setBank]=useState<RoomQuizQuestion[]>([]),[search,setSearch]=useState(''),[chosen,setChosen]=useState(''),[question,setQuestion]=useState(''),[options,setOptions]=useState(['','','','']),[correct,setCorrect]=useState(-1),[explanation,setExplanation]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 useEffect(()=>{dialog.current?.showModal();let active=true;loadBank().then(rows=>{if(active){setBank(rows);setLoading(false)}}).catch(()=>{if(active){setLoading(false);setError('Quiz library unavailable. You can create a new quiz.')}});return()=>{active=false}},[]);
 const clean=options.map(x=>x.trim());
 const valid=mode==='existing'?bank.some(x=>x.id===chosen):!!question.trim()&&clean.every(Boolean)&&new Set(clean.map(x=>x.toLowerCase())).size===4&&correct>=0;
 async function submit(){if(!valid||busy)return;setBusy(true);setError('');try{await onPublish(mode==='existing'?{id:id.current,kind:'quiz',bankId:chosen}:{id:id.current,kind:'quiz',question:question.trim(),options:clean,correctChoice:correct,explanation:explanation.trim()});onClose()}catch{setError('Quiz not confirmed. Retry.')}finally{setBusy(false)}}
 return <dialog ref={dialog} className="schoolday-activity-dialog" aria-label="Create quiz" onCancel={e=>{e.preventDefault();onClose()}}><div className="schoolday-activity-header"><button type="button" onClick={onClose} aria-label="Close">×</button><strong>Create quiz</strong><button type="button" disabled={!valid||busy} onClick={()=>void submit()}>Publish quiz</button></div><div className="schoolday-activity-body"><p className="schoolday-activity-note">One answer per member. Results are private; chat quizzes do not change wallet points.</p><section><button type="button" aria-pressed={mode==='existing'} onClick={()=>setMode('existing')}>Choose existing quiz</button><button type="button" aria-pressed={mode==='custom'} onClick={()=>setMode('custom')}>Create new quiz</button></section>{error&&<p role="alert">{error}</p>}{mode==='existing'?<><input aria-label="Search quizzes" placeholder="Search quizzes or subjects" value={search} onChange={e=>setSearch(e.target.value)}/>{loading?<p>Loading quiz library…</p>:<section>{bank.filter(q=>((q.subject+' '+q.question).toLowerCase().includes(search.trim().toLowerCase()))).map(q=><label key={q.id}><input type="radio" name="quiz-bank" checked={chosen===q.id} onChange={()=>setChosen(q.id)}/>{q.question}<small>{q.subject}</small></label>)}</section>}</>:<><label>Question<input value={question} maxLength={200} onChange={e=>setQuestion(e.target.value)}/></label><section><small>Select the correct answer</small>{options.map((v,n)=><div className="schoolday-option-row" key={n}><input type="radio" name="correct-quiz-answer" aria-label={'Correct answer '+String.fromCharCode(65+n)} checked={correct===n} onChange={()=>setCorrect(n)}/><input aria-label={'Answer '+String.fromCharCode(65+n)} placeholder={'Answer '+String.fromCharCode(65+n)} maxLength={100} value={v} onChange={e=>setOptions(old=>old.map((x,i)=>i===n?e.target.value:x))}/></div>)}</section><label>Explanation (optional)<textarea value={explanation} maxLength={1000} onChange={e=>setExplanation(e.target.value)}/></label></>}</div></dialog>
}
