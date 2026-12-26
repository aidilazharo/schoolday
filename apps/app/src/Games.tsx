import {gameChoicesFor,initialGameFor} from './gameCutoverPolicy';
import {lazy,Suspense,useLayoutEffect,useRef,useState} from 'react';
import {Chess,type Square} from 'chess.js';
import {initial,localMove,worldSnapshot,type Action,type Game,type State} from './gameModel';
import {newRoom,relayAddress} from './callProtocol';
import './games.css';
const World=lazy(()=>import('./World'));
const glyph:Record<string,string>={wp:'♙',wr:'♖',wn:'♘',wb:'♗',wq:'♕',wk:'♔',bp:'♟',br:'♜',bn:'♞',bb:'♝',bq:'♛',bk:'♚'};
const titles:Record<Game,string>={world:'Schoolday World',chess:'Chess',tic:'Tic-Tac-Toe'};

// Build-time rollback for the web lab only. Preserve the existing default
// and local saved data. This is not a multiplayer or membership gate.
const worldLabEnabled=import.meta.env.VITE_SCHOOLDAY_WORLD_LAB_ENABLED!=='false';
const worldCutoverBuild=import.meta.env.VITE_SCHOOLDAY_WORLD_CUTOVER==='true';
const gameChoices:readonly Game[]=gameChoicesFor(worldLabEnabled,worldCutoverBuild);
const defaultGame:Game=initialGameFor(worldLabEnabled,worldCutoverBuild);
const defaultEndpoint=import.meta.env.VITE_GAME_SIGNAL_URL||'';

export function Games({adult}:{adult:boolean}){
 const [game,setGame]=useState<Game>(defaultGame),[online,setOnline]=useState(false),[state,setState]=useState<State>(()=>initial(defaultGame));
 const [seat,setSeat]=useState(0),[room,setRoom]=useState(''),[endpoint,setEndpoint]=useState(defaultEndpoint);
 const [joined,setJoined]=useState(false),[ready,setReady]=useState(false),[status,setStatus]=useState(''),[selected,setSelected]=useState<Square|null>(null),[promotion,setPromotion]=useState('q');
 const socket=useRef<WebSocket|null>(null),chess=useRef(new Chess()),current=useRef(state);
 function update(s:State){current.current=s;setState(s)}
 function closeConnection(){
  const ws=socket.current;socket.current=null;
  if(ws){ws.onopen=null;ws.onmessage=null;ws.onerror=null;ws.onclose=null;ws.close()}
 }
 function disconnect(){closeConnection();setJoined(false);setReady(false)}
 useLayoutEffect(()=>closeConnection,[]);
 useLayoutEffect(()=>{
  if(adult)return;
  // Invalidate even a connection still waiting for its open event.
  const wasOnline=online||socket.current!==null;
  setRoom('');setEndpoint(defaultEndpoint);setSeat(0);
  if(!wasOnline)return;
  disconnect();setOnline(false);setStatus('');
  chess.current=new Chess();update(initial(game));setSelected(null);setPromotion('q');
 },[adult,game,online]);
 function reset(g:Game){if(!gameChoices.includes(g))return;disconnect();chess.current=new Chess();update(initial(g));setSelected(null);setRoom('');setStatus('');setGame(g)}
 function join(){
  if(!adult||socket.current)return;
  try{
   if(!/^[a-f0-9]{64}$/.test(room))throw Error('Enter a private 64-character room code.');
   const url=relayAddress(endpoint);if(new URL(url).pathname!=='/games')throw Error('Use the /games endpoint.');
   const ws=new WebSocket(url);socket.current=ws;setJoined(true);setStatus('Connecting');
   ws.onopen=()=>{if(socket.current===ws)ws.send(JSON.stringify({type:'join',game,seat,room}))};
   ws.onmessage=e=>{if(socket.current!==ws)return;try{
    if(typeof e.data!=='string'||(game==='world'&&e.data.length>4096))throw Error();
    const msg=JSON.parse(e.data);
    if(game==='world'&&msg?.type!=='invalid'&&msg?.type!=='error'){
     const snapshot=worldSnapshot(msg,seat);
     if(!snapshot)throw Error();
     update(snapshot);setReady(msg.ready);setStatus(msg.ready?'Both players connected':'Waiting for the other player');
    }else if(msg.type==='state'&&msg.state?.game===game&&msg.seat===seat){update(msg.state);setReady(msg.ready===true);setStatus(msg.ready?'Both players connected':'Waiting for the other player')}
    else if(msg.type==='invalid'){setStatus('Move rejected')}
    else if(msg.type==='error'){setStatus('Room rejected');disconnect()}
   }catch{setStatus('Invalid server response');disconnect()}};
   ws.onerror=()=>{if(socket.current===ws){setStatus('Connection failed');disconnect()}};
   ws.onclose=()=>{if(socket.current===ws){disconnect();setStatus('Game session ended; start a new room')}};
  }catch(e){setStatus(e instanceof Error?e.message:'Unable to join')}
 }
 function act(a:Action){if(online){if(!adult||!ready||socket.current?.readyState!==WebSocket.OPEN)return;socket.current.send(JSON.stringify({...a,revision:current.current.revision}));return}update(localMove(current.current,a,chess.current))}
 const canPlay=(!online||ready&&adult)&&state.winner===null,canTurn=canPlay&&(!online||seat===state.turn);
 const board=game==='chess'?new Chess(state.fen).board():[];
 const selectSquare=(sq:Square)=>{if(!canTurn)return;const piece=new Chess(state.fen).get(sq);if(piece?.color===(state.turn===0?'w':'b')){setSelected(sq);return}if(selected){act({type:'move',from:selected,to:sq,promotion});setSelected(null)}};
 return <section className="feature-card games-lab">
  <h2>Games lab</h2><p>Play locally or join a private two-player development room. No points, public matchmaking, chat or verified identity.</p>
  <div className="game-actions">{gameChoices.map(g=><button key={g} type="button" aria-pressed={game===g} onClick={()=>{if(game!==g)reset(g)}}>{titles[g]}</button>)}</div>
  <h3>{titles[game]}</h3>
  <label>Mode<select value={online?'online':'local'} onChange={e=>{reset(game);setOnline(e.target.value==='online')}}><option value="local">Local / same device</option>{adult&&<option value="online">Private multiplayer (adult demo)</option>}</select></label>
  {!adult&&<p>Connected games are unavailable for minors until verified contact and guardian safeguards exist. Local games are available.</p>}
  {online&&adult&&<><label>Signalling endpoint<input value={endpoint} disabled={joined} onChange={e=>setEndpoint(e.target.value)} placeholder="wss://your-host/games"/></label><label>Player<select value={seat} disabled={joined} onChange={e=>setSeat(Number(e.target.value))}><option value={0}>Player 1 / White / X</option><option value={1}>Player 2 / Black / O</option></select></label><label>Private room code<input value={room} disabled={joined} onChange={e=>setRoom(e.target.value.trim())} autoComplete="off" spellCheck={false}/></label><div className="game-actions"><button disabled={joined} onClick={()=>{try{setRoom(newRoom())}catch{setStatus('Secure random generator unavailable')}}}>Generate room code</button><button disabled={joined||!room||!endpoint} onClick={join}>Join</button><button disabled={!joined} onClick={()=>{disconnect();setStatus('Left game')}}>Leave</button></div><p>Share the code privately with a known adult tester. Select opposite player seats. A deployed WSS relay or reachable secure LAN relay is required.</p></>}
  <p role="status">{status}</p>
  {game!=='world'&&<p>{state.winner===null?(game==='chess'?(state.turn===0?'White':'Black'):(state.turn===0?'X':'O'))+' to move':state.winner==='draw'?'Draw':state.winner+' wins'}</p>}
  {game==='tic'&&<div className="tic-board">{state.board.map((v,i)=><button key={i} aria-label={'Square '+(i+1)} disabled={!canTurn||!!v} onClick={()=>act({type:'move',index:i})}>{v}</button>)}</div>}
  {game==='chess'&&<><label>Promotion<select value={promotion} onChange={e=>setPromotion(e.target.value)}><option value="q">Queen</option><option value="r">Rook</option><option value="b">Bishop</option><option value="n">Knight</option></select></label><div className="chess-board">{board.flat().map((p,i)=>{const sq=('abcdefgh'[i%8]+(8-Math.floor(i/8))) as Square;return <button key={sq} aria-label={sq} aria-pressed={selected===sq} className={(Math.floor(i/8)+i%8)%2?'dark-square':'light-square'} disabled={!canTurn} onClick={()=>selectSquare(sq)}>{p?glyph[p.color+p.type]:''}</button>})}</div></>}
  {worldLabEnabled&&game==='world'&&<Suspense fallback={<p>Loading 3D world…</p>}><World positions={state.positions} online={online} enabled={canPlay} seat={seat} onStep={direction=>act({type:'step',direction})} onOpenLocalChess={online?undefined:()=>reset('chess')} offlineAvatarPresets={!online} offlineCourseCues={!online} offlineTextPractice={!online}/></Suspense>}
  <button disabled={joined} onClick={()=>reset(game)}>New game</button>
 </section>;
}
