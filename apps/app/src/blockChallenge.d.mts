export type Cell={row:number,col:number};
type Board={cells:Cell[],complete:boolean};
export const challenge:Readonly<{id:string,size:number,quota:number,target:readonly Cell[]}>;
export function startChallenge():Board;
export function applyMove(board:Board,action:Cell & {type:'place'|'remove'}):Board;
export function encodeCheckpoint(board:Board):string|null;
export function restoreCheckpoint(raw:unknown):Board|null;
