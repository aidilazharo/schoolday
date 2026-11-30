import {Chess} from 'chess.js';
export type Game='chess'|'tic'|'world';
export type Direction='up'|'down'|'left'|'right';
export type Action={type:'move';index?:number;from?:string;to?:string;promotion?:string}|{type:'step';direction:Direction};
export type State={game:Game;revision:number;fen?:string;turn:number;board:string[];winner:string|null;positions:{x:number;z:number}[]};
const wins=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
export function initial(game:Game):State{return {game,revision:0,fen:game==='chess'?new Chess().fen():undefined,turn:0,board:Array(9).fill(''),winner:null,positions:[{x:-2,z:0},{x:2,z:0}]}}
export function localMove(s:State,a:Action,chess:Chess):State{
 if(s.winner!==null)return s;
 if(s.game==='world'&&a.type==='step'){const d={up:[0,1],down:[0,-1],left:[-1,0],right:[1,0]}[a.direction],p=s.positions[0];return {...s,revision:s.revision+1,positions:[{x:Math.max(-9,Math.min(9,p.x+d[0]*.5)),z:Math.max(-9,Math.min(9,p.z+d[1]*.5))},s.positions[1]]}}
 if(a.type!=='move')return s;
 if(s.game==='tic'){const i=a.index;if(i===undefined||!Number.isInteger(i)||i<0||i>8||s.board[i])return s;const board=s.board.slice(),mark=s.turn===0?'X':'O';board[i]=mark;return {...s,board,turn:1-s.turn,revision:s.revision+1,winner:wins.some(w=>w.every(n=>board[n]===mark))?mark:board.every(Boolean)?'draw':null}}
 if(s.game==='chess'&&a.from&&a.to){try{chess.move({from:a.from,to:a.to,promotion:a.promotion??'q'})}catch{return s}return {...s,fen:chess.fen(),turn:chess.turn()==='w'?0:1,revision:s.revision+1,winner:chess.isCheckmate()?(s.turn===0?'White':'Black'):chess.isDraw()?'draw':null}}
 return s;
}
