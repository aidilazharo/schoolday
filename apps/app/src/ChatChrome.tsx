import {useState,type ReactNode} from 'react';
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
export function ChatHeaderActions({children}:{children?:ReactNode}){
 const [notice,setNotice]=useState(''),[open,setOpen]=useState(false);
 return <div className="live-chat-header-actions"><button type="button" aria-label="Voice call" onClick={()=>setNotice('Voice calls are not available yet.')}><ChatGlyph name="phone"/></button><button type="button" aria-label="Video call" onClick={()=>setNotice('Video calls are not available yet.')}><ChatGlyph name="video"/></button><button type="button" aria-label="Chat menu" aria-expanded={open} onClick={()=>setOpen(!open)}><ChatGlyph name="more"/></button>{open&&<div className="live-chat-menu">{children}<button type="button" onClick={()=>setNotice('Message search is not available yet.')}>Search messages</button><button type="button" onClick={()=>setNotice('Mute notifications is not available yet.')}>Mute notifications</button></div>}{notice&&<div className="live-chat-feature-notice" role="status">{notice}<button type="button" onClick={()=>setNotice('')} aria-label="Dismiss notice">×</button></div>}</div>
}
export function ChatComposerControls({hasText,canSend,children}:{hasText:boolean;canSend:boolean;children:ReactNode}){
 const [notice,setNotice]=useState(''),[attachments,setAttachments]=useState(false);
 const unavailable=(feature:string)=>{setAttachments(false);setNotice(feature+' is not available yet.')};
 return <><div className="live-composer-controls"><button className="live-composer-tool" type="button" aria-label="Add attachment" aria-expanded={attachments} onClick={()=>setAttachments(!attachments)}><ChatGlyph name="plus"/></button><div className="live-composer-field">{children}<button className="live-composer-tool" type="button" aria-label="Stickers" onClick={()=>unavailable('Stickers')}><ChatGlyph name="sticker"/></button></div><button className="live-composer-tool" type="button" aria-label="Camera" onClick={()=>unavailable('Camera')}><ChatGlyph name="camera"/></button>{hasText?<button type="submit" className="live-composer-primary" aria-label="Send" disabled={!canSend}><ChatGlyph name="send"/></button>:<button type="button" className="live-composer-primary" aria-label="Voice message" onClick={()=>unavailable('Voice messages')}><ChatGlyph name="mic"/></button>}</div>{attachments&&<div className="live-chat-menu live-attachment-menu">{['Photos','Documents','Camera','Location','Contact'].map(x=><button type="button" key={x} onClick={()=>unavailable(x)}>{x}</button>)}</div>}{notice&&<div className="live-chat-feature-notice" role="status">{notice}<button type="button" onClick={()=>setNotice('')} aria-label="Dismiss notice">×</button></div>}</>
}
