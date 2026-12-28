import {WebSocketServer,WebSocket} from 'ws';
import {Chess} from 'chess.js';
const wins=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
const types=['chess','tic','world'];
export function createGame(game){
 if(!types.includes(game))throw Error('Unknown game');
 return {game,revision:0,chess:game==='chess'?new Chess():null,board:Array(9).fill(''),turn:0,winner:null,positions:[{x:-2,z:0},{x:2,z:0}]};
}
export function snapshot(s){return {game:s.game,revision:s.revision,fen:s.chess?.fen(),turn:s.chess?(s.chess.turn()==='w'?0:1):s.turn,board:s.board,winner:s.winner,positions:s.positions}}
export function applyGame(s,seat,a){
 if(!a||typeof a!=='object'||![0,1].includes(seat)||s.winner!==null)return false;
 if(s.game==='world'){
  if(a.type!=='step'||!['up','down','left','right'].includes(a.direction))return false;
  const p=s.positions[seat],d={up:[0,1],down:[0,-1],left:[-1,0],right:[1,0]}[a.direction];
  s.positions[seat]={x:Math.max(-9,Math.min(9,p.x+d[0]*.5)),z:Math.max(-9,Math.min(9,p.z+d[1]*.5))};
 }else{
  if(a.revision!==s.revision||a.type!=='move')return false;
  if(s.game==='tic'){
   if(s.turn!==seat||!Number.isInteger(a.index)||a.index<0||a.index>8||s.board[a.index])return false;
   const mark=seat===0?'X':'O';s.board[a.index]=mark;
   if(wins.some(w=>w.every(i=>s.board[i]===mark)))s.winner=mark;else if(s.board.every(Boolean))s.winner='draw';s.turn=1-seat;
  }else{
   if((s.chess.turn()==='w'?0:1)!==seat||typeof a.from!=='string'||typeof a.to!=='string'||!/^[a-h][1-8]$/.test(a.from)||!/^[a-h][1-8]$/.test(a.to)||!['q','r','b','n'].includes(a.promotion))return false;
   try{if(!s.chess.move({from:a.from,to:a.to,promotion:a.promotion}))return false}catch{return false}
   if(s.chess.isCheckmate())s.winner=seat===0?'White':'Black';else if(s.chess.isDraw())s.winner='draw';
  }
 }
 s.revision++;return true;
}
export function attachGames(http,origins,{worldCutover=false}={}){
 const wss=new WebSocketServer({noServer:true,maxPayload:4096,perMessageDeflate:false}),rooms=new Map();
 const send=(ws,data)=>{if(ws?.readyState===WebSocket.OPEN)ws.send(JSON.stringify(data))};
 const broadcast=r=>r.peers.forEach((ws,seat)=>send(ws,{type:'state',seat,ready:r.peers.filter(Boolean).length===2,state:snapshot(r.state)}));
 const drop=(key,r)=>{if(rooms.get(key)!==r)return;rooms.delete(key);clearTimeout(r.timer);r.peers.forEach(ws=>ws?.close(1000,'Game ended'))};
 const upgrade=(req,socket,head)=>{if(req.url!=='/games')return;if(!origins.has(req.headers.origin)||wss.clients.size>=200){socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');socket.destroy();return}wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws))};
 http.on('upgrade',upgrade);
 wss.on('connection',ws=>{
  let room,key,seat,windowStart=Date.now(),count=0,alive=true;
  const joinTimeout=setTimeout(()=>ws.close(1008,'Join required'),10000);
  const heartbeat=setInterval(()=>{if(!alive){ws.terminate();return}alive=false;ws.ping()},30000);
  ws.on('pong',()=>{alive=true});ws.on('error',()=>ws.terminate());
  const reject=()=>{send(ws,{type:'error'});ws.close(1008,'Invalid game request')};
  ws.on('message',(raw,binary)=>{
   if(Date.now()-windowStart>=1000){windowStart=Date.now();count=0}
   if(binary||++count>25){reject();return}
   let a;try{a=JSON.parse(raw.toString('utf8'))}catch{reject();return}
   if(!a||typeof a!=='object'){reject();return}
   if(!room){
    if(a.game==='world'||a.type!=='join'||typeof a.room!=='string'||!/^[a-f0-9]{64}$/.test(a.room)||!types.includes(a.game)||![0,1].includes(a.seat)){reject();return}
    const existing=rooms.get(a.room);
    if(worldCutover&&a.game==='tic'&&!existing){reject();return}
    if(existing&&(existing.state.game!==a.game||existing.peers[a.seat])||!existing&&rooms.size>=100){reject();return}
    key=a.room;seat=a.seat;room=existing??{state:createGame(a.game),peers:[null,null],timer:null};
    if(!existing){const r=room;room.timer=setTimeout(()=>drop(key,r),1800000);rooms.set(key,room)}
    room.peers[seat]=ws;clearTimeout(joinTimeout);broadcast(room);return;
   }
   if(room.peers.filter(Boolean).length!==2||!applyGame(room.state,seat,a)){send(ws,{type:'invalid'});broadcast(room);return}broadcast(room);
  });
  ws.on('close',()=>{clearTimeout(joinTimeout);clearInterval(heartbeat);if(room)drop(key,room)});
 });
 return {close(){http.off('upgrade',upgrade);for(const [k,r] of rooms)drop(k,r);for(const ws of wss.clients)ws.terminate();wss.close()}};
}
