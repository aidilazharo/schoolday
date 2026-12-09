import {useEffect,useRef,useState} from 'react';
type Game={id:string;board:string[];turn:string;result:string|null;revision:number;ready:boolean;mark:string};
type Request=<T>(path:string,body?:object,token?:string)=>Promise<T>;
const root='/v1/auth/games/tic';
export function LiveTicTacToe({token,request}:{token:string;request:Request}){
 const [games,setGames]=useState<Game[]>([]),[selected,setSelected]=useState(''),[code,setCode]=useState(''),[balance,setBalance]=useState<number|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const lock=useRef(false),pendingCreate=useRef(''),refreshVersion=useRef(0);
 const game=games.find(g=>g.id===selected);
 async function refresh(){const rev=++refreshVersion.current;try{const r=await request<{games:Game[];balance:number}>(root+'/list',undefined,token);if(!lock.current&&rev===refreshVersion.current){setGames(r.games);setBalance(r.balance)}}catch(e){if(rev===refreshVersion.current)setError(e instanceof Error?e.message:'Unable to load games')}}
 useEffect(()=>{void refresh();const timer=window.setInterval(()=>{if(!lock.current)void refresh()},4000);return()=>window.clearInterval(timer)},[token,request]);
 async function act(action:string,id:string,index?:number){if(lock.current)return;lock.current=true;refreshVersion.current++;setBusy(true);setError('');try{
  const r=await request<{game:Game;balance:number}>(root+'/'+action,{id,...(index===undefined?{}:{index,revision:game?.revision})},token);
  setGames(old=>[r.game,...old.filter(g=>g.id!==r.game.id)]);setSelected(r.game.id);setBalance(r.balance);if(action==='create')pendingCreate.current='';
 }catch(e){setError(e instanceof Error?e.message:'Game request failed')}finally{lock.current=false;setBusy(false);void refresh()}}
 return <section className="live-card live-pair-card"><h2>Tic-tac-toe</h2><p>Win +1 · Lose −1 · Draw 0 activity points. No purchased credits are used.</p><p>Activity points: {balance??'—'}</p>
 <button disabled={busy} onClick={()=>{pendingCreate.current ||= crypto.randomUUID();void act('create',pendingCreate.current)}}>Create game</button>
 <label>Invitation code<input value={code} onChange={e=>setCode(e.target.value.trim().toLowerCase())}/></label><button disabled={busy||!code} onClick={()=>void act('join',code)}>Join game</button>
 {games.length>0&&<label>My games<select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Select a game</option>{games.map(g=><option key={g.id} value={g.id}>{g.result?'Completed':g.ready?'In progress':'Waiting'} · {g.id.slice(0,8)}</option>)}</select></label>}
 {game&&<><p>You are {game.mark}</p>{!game.ready?<><p>Share this invitation code with another registered player.</p><input aria-label="Game invitation code" readOnly value={game.id}/><button onClick={()=>void navigator.clipboard.writeText(game.id).catch(()=>setError('Select and copy the code manually.'))}>Copy code</button></>:<p role="status">{game.result?(game.result==='draw'?'Draw · 0 points':game.result===game.mark?'You won · +1 point':'You lost · −1 point'):game.turn===game.mark?'Your turn':'Opponent’s turn'}</p>}
 <div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:8}}>{game.board.map((v,i)=><button key={i} aria-label={'Square '+(i+1)} disabled={busy||!!v||!game.ready||!!game.result||game.turn!==game.mark} style={{aspectRatio:'1',fontSize:'2rem'}} onClick={()=>void act('move',game.id,i)}>{v||' '}</button>)}</div></>}
 {error&&<p role="alert">{error}</p>}</section>
}
