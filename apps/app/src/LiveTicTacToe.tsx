import {studentGrant,WorldAccess} from './WorldAccess';
import {downloadReturnPass} from './worldDownload';
import {legacyCreationAllowed} from './gameCutoverPolicy';
import {lazy,Suspense,useEffect,useRef,useState} from 'react';
type Game={id:string;board:string[];turn:string;result:string|null;revision:number;ready:boolean;mark:string};
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
const root='/v1/auth/games/tic';
const worldCutoverBuild=import.meta.env.VITE_SCHOOLDAY_WORLD_CUTOVER==='true';
const OfflineWorld=(import.meta.env.VITE_SCHOOLDAY_OFFLINE_WORLD==='true'||worldCutoverBuild)
 ? lazy(()=>import('./OfflineWorld')) : null;

export function LiveTicTacToe(props:{token:string;request:Request}){
 // Remount on account changes. A grant never enters storage or survives relaunch.
 return OfflineWorld?<VerifiedWorld key={props.token} {...props}/>:<Matches {...props}/>;
}

function VerifiedWorld(props:{token:string;request:Request}){
 const [playing,setPlaying]=useState(false);
 const [pending,setPending]=useState(false);
 const [notice,setNotice]=useState('');
 const attempt=useRef(0);
 useEffect(()=>{
  function close(){attempt.current++;setPlaying(false);setPending(false)}
  window.addEventListener('pagehide',close);
  document.addEventListener('visibilitychange',close);
  return ()=>{attempt.current++;window.removeEventListener('pagehide',close);document.removeEventListener('visibilitychange',close)};
 },[]);
 async function open(){
  const id=++attempt.current,start=performance.now();
  setPending(true);setNotice('');
  try{
   if(!props.token)throw Error();
   const validForMs=await studentGrant(props.request,props.token);
   if(attempt.current!==id)return;
   const left=validForMs-(performance.now()-start);
   if(!Number.isSafeInteger(validForMs)||validForMs>60000||left<=0||document.hidden)throw Error();
   setPlaying(true);
   window.setTimeout(()=>{if(attempt.current===id){setPlaying(false);setNotice('Verify student access again.')}},left);
  }catch{if(attempt.current===id)setNotice('World requires verified school enrollment for students under 18.')}
  finally{if(attempt.current===id)setPending(false)}
 }
 return <>
  <button type="button" disabled={pending} onClick={()=>{if(playing){attempt.current++;setPlaying(false)}else void open()}}>
   {playing?(worldCutoverBuild?'Existing games and results':'Back to Tic-tac-toe'):'Play Schoolday World offline'}
  </button>
  {!playing&&import.meta.env.VITE_WORLD_VERIFICATION_KEY&&<WorldAccess {...props}/>}
  {notice&&<p role="status">{notice}</p>}
  {playing&&OfflineWorld?<Suspense fallback={<p>Opening Schoolday World…</p>}><OfflineWorld download={downloadReturnPass}/></Suspense>:<Matches {...props}/>}
 </>;
}

function Matches({token,request}:{token:string;request:Request}){
 const [games,setGames]=useState<Game[]>([]),[selected,setSelected]=useState(''),[code,setCode]=useState(''),[balance,setBalance]=useState<number|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[newGamesAllowed,setNewGamesAllowed]=useState(false);
 const lock=useRef(false),pendingCreate=useRef(''),refreshVersion=useRef(0);
 const game=games.find(g=>g.id===selected);
 const winning=new Set(game?.result&&game.result!=='draw'?[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]].filter(line=>line.every(i=>game.board[i]===game.result)).flat():[]);
 async function refresh(){const rev=++refreshVersion.current;try{const r=await request<{games:Game[];balance:number;newGamesAllowed?:boolean}>(root+'/list',undefined,token);if(!lock.current&&rev===refreshVersion.current){setGames(r.games);setBalance(r.balance);setNewGamesAllowed(legacyCreationAllowed(worldCutoverBuild,r.newGamesAllowed))}}catch(e){if(rev===refreshVersion.current){setNewGamesAllowed(false);setError(e instanceof Error?e.message:'Unable to load games')}}}
 useEffect(()=>{void refresh();const timer=window.setInterval(()=>{if(!lock.current)void refresh()},4000);return()=>window.clearInterval(timer)},[token,request]);
 async function act(action:string,id:string,index?:number){if(lock.current||(action==='create'&&!newGamesAllowed))return;lock.current=true;refreshVersion.current++;setBusy(true);setError('');try{
  const r=await request<{game:Game;balance:number}>(root+'/'+action,{id,...(index===undefined?{}:{index,revision:game?.revision})},token);
  setGames(old=>[r.game,...old.filter(g=>g.id!==r.game.id)]);setSelected(r.game.id);setBalance(r.balance);if(action==='create')pendingCreate.current='';
 }catch(e){setError(e instanceof Error?e.message:'Game request failed')}finally{lock.current=false;setBusy(false);void refresh()}}
 return <section className="live-card live-pair-card"><div className="schoolday-tic-hero"><div><h2>{newGamesAllowed?'Tic-tac-toe':'Existing Tic-tac-toe games'}</h2><p>{newGamesAllowed?'Challenge a friend':'Finish existing matches or review results'}</p></div><strong>{balance??'—'}<small>Activity pts</small></strong></div><p className="schoolday-tic-rules"><span>Win +1</span><span>Draw 0</span><span>Lose −1</span></p><p>Activity points only. Purchased credits are never used.</p>
 {newGamesAllowed&&<button disabled={busy} onClick={()=>{pendingCreate.current ||= crypto.randomUUID();void act('create',pendingCreate.current)}}>Create game</button>}
 <label>Invitation code<input value={code} onChange={e=>setCode(e.target.value.trim().toLowerCase())}/></label><button disabled={busy||!code} onClick={()=>void act('join',code)}>Join existing game</button>
 {games.length>0&&<label>My games<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Select a game</option>{games.map(g=><option key={g.id} value={g.id}>{g.result?'Completed':g.ready?'In progress':'Waiting'} · {g.id.slice(0,8)}</option>)}</select></label>}
 {game&&<><p>You are {game.mark}</p>{!game.ready?<><p>Share this invitation code with another registered player.</p><input aria-label="Game invitation code" readOnly value={game.id}/><button onClick={()=>void navigator.clipboard.writeText(game.id).catch(()=>setError('Select and copy the code manually.'))}>Copy code</button></>:<p role="status">{game.result?(game.result==='draw'?'Draw · 0 points':game.result===game.mark?'You won · +1 point':'You lost · −1 point'):game.turn===game.mark?'Your turn':'Opponent’s turn'}</p>}
 <div className="schoolday-tic-board">{game.board.map((v,i)=><button key={i} aria-label={'Square '+(i+1)+', '+(v||'empty')} className={'schoolday-tic-cell '+(v==='X'?'mark-x':v==='O'?'mark-o':'mark-empty')+(winning.has(i)?' winner':'')} disabled={busy||!!v||!game.ready||!!game.result||game.turn!==game.mark}  onClick={()=>void act('move',game.id,i)}>{v==='X'?'×':v==='O'?'○':'·'}</button>)}</div></>}
 {error&&<p role="alert">{error}</p>}</section>
}
