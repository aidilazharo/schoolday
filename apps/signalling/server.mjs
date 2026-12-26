import {createServer} from 'node:http';
import {WebSocketServer,WebSocket} from 'ws';
import {attachGames} from './games.mjs';
import {pathToFileURL} from 'node:url';

const MAX=65536;
const ROOM_TTL=30*60*1000;
// Pair capability is a development-only secret, not a Schoolday identity or authorization grant.
export function createRelay({origins=['http://localhost:5173','http://127.0.0.1:5173'],maxRooms=100,maxClients=200,roomTtl=ROOM_TTL,worldCutover=false}={}){
  const rooms=new Map();
  const allowed=new Set(origins);
  const http=createServer((req,res)=>{res.writeHead(req.url==='/health'?200:404,{'Content-Type':'text/plain','Cache-Control':'no-store'});res.end(req.url==='/health'?'ok':'not found')});
  const wss=new WebSocketServer({noServer:true,maxPayload:MAX,perMessageDeflate:false});
  const send=(ws,value)=>{if(ws?.readyState===WebSocket.OPEN)ws.send(JSON.stringify(value))};
  const drop=(key,room)=>{if(rooms.get(key)!==room)return;rooms.delete(key);clearTimeout(room.timer);for(const peer of Object.values(room.peers))peer.close(1000,'Session ended')};
  const gameRelay=attachGames(http,allowed,{worldCutover});
  http.on('upgrade',(req,socket,head)=>{
    if(req.url==='/games')return;
    if(req.url!=='/calls'||!allowed.has(req.headers.origin)||wss.clients.size>=maxClients){socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');socket.destroy();return}
    wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws));
  });
  wss.on('connection',ws=>{
    let key,room,role,count=0,alive=true;
    const joinTimeout=setTimeout(()=>ws.close(1008,'Join required'),10000);
    const heartbeat=setInterval(()=>{if(!alive){ws.terminate();return}alive=false;ws.ping()},30000);
    ws.on('pong',()=>{alive=true});
    ws.on('error',()=>ws.terminate());
    const reject=()=>{send(ws,{type:'error'});ws.close(1008,'Invalid signalling')};
    ws.on('message',(raw,binary)=>{
      if(binary||++count>8){reject();return}
      let message;try{message=JSON.parse(raw.toString('utf8'))}catch{reject();return}
      if(!message||typeof message!=='object'){reject();return}
      if(!room){
        if(message.type!=='join'||typeof message.room!=='string'||!/^[a-f0-9]{64}$/.test(message.room)||!['caller','callee'].includes(message.role)){reject();return}
        const existing=rooms.get(message.room);
        if(existing?.peers[message.role]||(!existing&&rooms.size>=maxRooms)){reject();return}
        key=message.room;role=message.role;
        if(existing)room=existing;
        else{room={peers:Object.create(null),phase:'waiting',timer:setTimeout(()=>drop(key,room),roomTtl)};rooms.set(key,room)}
        room.peers[role]=ws;clearTimeout(joinTimeout);
        if(room.peers.caller&&room.peers.callee){room.phase='offer';send(room.peers.caller,{type:'ready'});send(room.peers.callee,{type:'ready'})}
        return;
      }
      const type=message.type;
      if(typeof message.sdp!=='string'||!message.sdp.startsWith('v=0')||message.sdp.length>MAX-256||!((type==='offer'&&role==='caller'&&room.phase==='offer')||(type==='answer'&&role==='callee'&&room.phase==='answer'))){reject();return}
      room.phase=type==='offer'?'answer':'complete';
      send(room.peers[role==='caller'?'callee':'caller'],{type,sdp:message.sdp});
    });
    ws.on('close',()=>{clearTimeout(joinTimeout);clearInterval(heartbeat);if(room)drop(key,room)});
  });
  return {http,wss,close:()=>{gameRelay.close();for(const [key,room] of rooms)drop(key,room);for(const ws of wss.clients)ws.terminate();wss.close();http.close()}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const origins=(process.env.CALL_ORIGINS||'http://localhost:5173,http://127.0.0.1:5173').split(',').map(s=>s.trim()).filter(Boolean);
  const relay=createRelay({origins,worldCutover:process.env.SCHOOLDAY_WORLD_CUTOVER==='true'});
  relay.http.listen(Number(process.env.PORT||8788),process.env.HOST||'127.0.0.1',()=>console.log('Schoolday development signalling ready'));
}
