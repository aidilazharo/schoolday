// Fixed internal fixture only. No storage, engine, network, or live catalogue.
export const challenge=Object.freeze({
 id:'fixture-block-bridge',
 size:4,
 quota:4,
 target:Object.freeze([
  Object.freeze({row:0,col:0}),Object.freeze({row:1,col:0}),
  Object.freeze({row:1,col:1}),Object.freeze({row:1,col:2}),
 ]),
});
const version=1,maxCheckpointLength=160;
const index=({row,col})=>row*challenge.size+col;
const targetIndexes=new Set(challenge.target.map(index));
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const exactKeys=(value,keys)=>object(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

function coordinate(value){
 return Number.isInteger(value)&&value>=0&&value<challenge.size;
}
function normalizedCells(value){
 if(!Array.isArray(value)||value.length>challenge.quota)return null;
 const cells=[],seen=new Set();
 for(const cell of value){
  if(!exactKeys(cell,['row','col'])||!coordinate(cell.row)||!coordinate(cell.col))return null;
  const key=index(cell);
  if(seen.has(key))return null;
  seen.add(key);
  // Fresh coordinate copies are not shared with either input or catalogue.
  cells.push({row:cell.row===0?0:cell.row,col:cell.col===0?0:cell.col});
 }
 return cells.sort((a,b)=>index(a)-index(b));
}
function stateFrom(cells){
 return {cells,complete:cells.length===challenge.target.length&&cells.every(cell=>targetIndexes.has(index(cell)))};
}
export function startChallenge(){
 return stateFrom([]);
}
export function applyMove(state,action){
 if(!exactKeys(action,['type','row','col'])||!['place','remove'].includes(action.type)||
  !coordinate(action.row)||!coordinate(action.col))return state;
 const cells=normalizedCells(state?.cells);
 if(!cells)return state;
 const key=index(action),existing=cells.findIndex(cell=>index(cell)===key);
 if(action.type==='remove'){
  if(existing===-1)return state;
  cells.splice(existing,1);
 }else{
  if(existing!==-1||cells.length===challenge.quota)return state;
  cells.push({row:action.row===0?0:action.row,col:action.col===0?0:action.col});
  cells.sort((a,b)=>index(a)-index(b));
 }
 return stateFrom(cells);
}
export function encodeCheckpoint(state){
 const cells=normalizedCells(state?.cells);
 return cells?JSON.stringify({version,challengeId:challenge.id,cells}):null;
}
export function restoreCheckpoint(raw){
 if(typeof raw!=='string'||raw.length>maxCheckpointLength)return null;
 try{
  const record=JSON.parse(raw);
  if(!exactKeys(record,['version','challengeId','cells'])||record.version!==version||record.challengeId!==challenge.id)return null;
  const cells=normalizedCells(record.cells);
  return cells?stateFrom(cells):null;
 }catch{return null;}
}
