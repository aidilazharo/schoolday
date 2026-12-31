import {useState,useRef,useEffect,type ReactNode} from 'react';
import {MAX_PHOTO_SOURCE,MAX_ROOM_UPLOAD,prepareRoomPhoto} from './roomPhoto';
import {ChatActivityCreator,attachmentItems,ChatQuizCreator,type RoomQuizQuestion} from './ChatActivityCreator';
const paths:Record<string,string>={
 phone:'M5 3h4l2 5-3 2c1 3 3 5 6 6l2-3 5 2v4c0 2-2 3-4 2C9 19 5 15 3 7 2 5 3 3 5 3Z',
 video:'M3 5h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM17 9l6-4v14l-6-4',
 plus:'M12 4v16M4 12h16',
 sticker:'M6 3h12a3 3 0 0 1 3 3v8l-7 7H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3ZM14 21v-5a2 2 0 0 1 2-2h5',
 camera:'M3 6h4l2-3h6l2 3h4v15H3ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
 mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 11v1a7 7 0 0 0 14 0v-1M12 19v3M8 22h8',
 send:'M3 3l19 9-19 9 3-9-3-9ZM6 12h16',
 more:'M12 4h.01M12 12h.01M12 20h.01'
};
export function ChatGlyph({name}:{name:string}){return <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth={name==='more'?3.5:1.8} strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>}
export function ChatHeaderActions({children,renderCall}:{children?:ReactNode;renderCall?:(video:boolean,close:()=>void)=>ReactNode}){
 const [call,setCall]=useState<boolean|null>(null);
 const [notice,setNotice]=useState(''),[open,setOpen]=useState(false);
 return <div className="live-chat-header-actions"><button type="button" aria-label="Voice call" onClick={()=>renderCall?setCall(false):setNotice('Voice calls are not available yet.')}><ChatGlyph name="phone"/></button><button type="button" aria-label="Video call" onClick={()=>renderCall?setCall(true):setNotice('Video calls are not available yet.')}><ChatGlyph name="video"/></button><button type="button" aria-label="Chat menu" aria-expanded={open} onClick={()=>setOpen(!open)}><ChatGlyph name="more"/></button>{open&&<div className="live-chat-menu">{children}<button type="button" onClick={()=>setNotice('Message search is not available yet.')}>Search messages</button><button type="button" onClick={()=>setNotice('Mute notifications is not available yet.')}>Mute notifications</button></div>}{call!==null&&renderCall?.(call,()=>setCall(null))}{notice&&<div className="live-chat-feature-notice" role="status">{notice}<button type="button" onClick={()=>setNotice('')} aria-label="Dismiss notice">×</button></div>}</div>
}
export function ChatComposerControls({hasText,canSend,children,onDraft,onPoll,loadQuizBank,onMedia}:{hasText:boolean;canSend:boolean;children:ReactNode;onDraft?:(text:string)=>void;onPoll?:(payload:object)=>Promise<void>;loadQuizBank?:()=>Promise<RoomQuizQuestion[]>;onMedia?:(file:File)=>Promise<void>}){
 const [notice,setNotice]=useState(''),[attachments,setAttachments]=useState(false),[creator,setCreator]=useState<'Poll'|'Event'|'Quiz'|null>(null);
 const unavailable=(feature:string)=>{setAttachments(false);setNotice(feature+' is not available yet.')};
 const gallery=useRef<HTMLInputElement>(null),video=useRef<HTMLInputElement>(null),camera=useRef<HTMLInputElement>(null),documents=useRef<HTMLInputElement>(null);
 const templates:Record<string,string>={Location:'Location: ',Contact:'Contact\nName: \nEmail or phone: ',Quiz:'Quiz\nQuestion: \nA. \nB. \nC. \nD. ',Event:'Event\nTitle: \nDate and time: \nLocation: \nDetails: ',Poll:'Poll\nQuestion: \n1. \n2. '};
 const [selected,setSelected]=useState<File|null>(null),[preview,setPreview]=useState(''),[mediaBusy,setMediaBusy]=useState(false);const mediaLock=useRef(false),selectionRevision=useRef(0);
 const [validating,setValidating]=useState(false);
 useEffect(()=>()=>{selectionRevision.current++},[]);
 useEffect(()=>{if(!selected||!['image/jpeg','image/png','image/webp'].includes(selected.type)){setPreview('');return}const url=URL.createObjectURL(selected);setPreview(url);return()=>URL.revokeObjectURL(url)},[selected]);
 function choose(feature:string){if(mediaLock.current)return;selectionRevision.current++;setValidating(false);setAttachments(false);setNotice('');if(feature==='Photos')gallery.current?.click();else if(feature==='Videos')video.current?.click();else if(feature==='Poll'){if(onPoll)setCreator('Poll');else setNotice('Live polls unavailable. Refresh after the service is updated.')}else if(feature==='Quiz'){if(onPoll&&loadQuizBank)setCreator('Quiz');else setNotice('Live quizzes unavailable in this chat.')}else if(onDraft&&feature==='Event')setCreator('Event');else if(onDraft&&Object.hasOwn(templates,feature)){onDraft(templates[feature]);setNotice(feature==='Location'?'Enter a place or map link, then send.':feature==='Contact'?'Enter contact details with permission, then send.':'Edit the draft before sending.')}else if(feature==='Camera')camera.current?.click();else if(feature==='Documents')documents.current?.click();else unavailable(feature)}
 async function select(file:File|undefined,photoPicker=false){
  if(!file||mediaLock.current)return;
  const revision=++selectionRevision.current;
  setValidating(false);
  const photo=!!onMedia&&(file.type.startsWith('image/')||photoPicker&&(!file.type||file.type==='application/octet-stream'));
  if(file.size<1||file.size>(photo?MAX_PHOTO_SOURCE:MAX_ROOM_UPLOAD)){setNotice(file.size>MAX_ROOM_UPLOAD&&photo?'Select a photo up to 32 MB.':'Select a file up to 10 MB.');return}
  if(!photo&&!['image/jpeg','image/png','image/webp','image/heic','image/heif','video/mp4','video/quicktime','application/pdf'].includes(file.type)){setNotice('Unsupported file type.');return}
  setValidating(true);
  try{
   if(photo){
    const prepared=await prepareRoomPhoto(file);
    if(selectionRevision.current!==revision||mediaLock.current)return;
    setSelected(prepared);setNotice('');return;
   }
   const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
   if(selectionRevision.current!==revision||mediaLock.current)return;
   const match=(offset:number,signature:number[])=>signature.every((byte,index)=>bytes[offset+index]===byte);
   const ascii=(offset:number,value:string)=>match(offset,Array.from(value,v=>v.charCodeAt(0)));
   const valid=file.type==='image/jpeg'?match(0,[255,216,255]):file.type==='image/png'?match(0,[137,80,78,71,13,10,26,10]):file.type==='application/pdf'?ascii(0,'%PDF-'):file.type==='image/webp'?ascii(0,'RIFF')&&ascii(8,'WEBP'):bytes.length>=12&&ascii(4,'ftyp');
   if(!valid){setNotice('Unsupported file content.');return}
   setSelected(file);setNotice(onMedia?'':'Secure attachment sending is unavailable in this private chat.');
  }catch(error){if(selectionRevision.current===revision)setNotice(error instanceof Error?error.message:'Unable to preview file.')}
  finally{if(selectionRevision.current===revision)setValidating(false)}
 }

 return <><input ref={gallery} type="file" accept="image/*" hidden onChange={e=>{select(e.target.files?.[0],true);e.target.value=''}}/><input ref={video} type="file" accept="video/mp4,video/quicktime" hidden onChange={e=>{select(e.target.files?.[0]);e.target.value=''}}/><input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={e=>{select(e.target.files?.[0],true);e.target.value=''}}/><input ref={documents} type="file" accept="application/pdf,.pdf" hidden onChange={e=>{select(e.target.files?.[0]);e.target.value=''}}/>{selected&&<div className="schoolday-attachment-preview">{preview&&<img src={preview} alt="Selected photo" style={{display:'block',maxWidth:'100%',maxHeight:180,objectFit:'contain'}}/>}{!preview&&<span>{selected.type.startsWith('video/')?'Video':'Document'}</span>}{onMedia&&<button type="button" disabled={mediaBusy||validating} onClick={async()=>{if(mediaLock.current||validating)return;mediaLock.current=true;setMediaBusy(true);try{await onMedia(selected);setSelected(null);setNotice('Attachment sent.')}catch(e){setNotice(e instanceof Error?e.message:'Delivery not confirmed. Retry.')}finally{mediaLock.current=false;setMediaBusy(false)}}}>{mediaBusy?'Sending…':'Send attachment'}</button>}<button type="button" disabled={mediaBusy} onClick={()=>{selectionRevision.current++;setValidating(false);setSelected(null);setNotice('')}} aria-label="Cancel attachment">×</button></div>}<div className="live-composer-controls"><button className="live-composer-tool" type="button" aria-label="Add attachment" aria-expanded={attachments} onClick={()=>setAttachments(!attachments)}><ChatGlyph name="plus"/></button><div className="live-composer-field">{children}<button className="live-composer-tool" type="button" aria-label="Stickers" onClick={()=>unavailable('Stickers')}><ChatGlyph name="sticker"/></button></div><button className="live-composer-tool" type="button" aria-label="Camera" onClick={()=>choose('Camera')}><ChatGlyph name="camera"/></button>{hasText?<button type="submit" className="live-composer-primary" aria-label="Send" disabled={!canSend}><ChatGlyph name="send"/></button>:<button type="button" className="live-composer-primary" aria-label="Voice message" onClick={()=>unavailable('Voice messages')}><ChatGlyph name="mic"/></button>}</div>{attachments&&<div className="schoolday-attachment-sheet" aria-label="Attachments"><div className="schoolday-sheet-handle"/><div className="schoolday-attachment-grid">{attachmentItems.map(x=><button type="button" key={x.name} onClick={()=>choose(x.name)}><span style={{color:x.color}} className="schoolday-attachment-icon"><svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={x.path}/></svg></span><span>{x.name==='Documents'?'Document':x.name}</span><small>{x.paid?'Points on send':'Free'}</small></button>)}</div><button type="button" className="schoolday-sheet-close" onClick={()=>setAttachments(false)}>Close</button></div>}{creator==='Quiz'&&onPoll&&loadQuizBank?<ChatQuizCreator onClose={()=>setCreator(null)} loadBank={loadQuizBank} onPublish={onPoll}/>:creator&&creator!=='Quiz'&&<ChatActivityCreator onPoll={onPoll?async payload=>{await onPoll(payload);setCreator(null)}:undefined} kind={creator} onClose={()=>setCreator(null)} onDraft={text=>{onDraft?.(text);setCreator(null);setNotice('Draft added. Send as a text message; live voting and RSVP are not available yet.')}}/>}{notice&&<div className="live-chat-feature-notice" role="status">{notice}<button type="button" onClick={()=>setNotice('')} aria-label="Dismiss notice">×</button></div>}</>
}
