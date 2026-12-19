// Synthetic projection proof only. No ranking routes, account records or UI imports.
const fixtureViewer='fixture-viewer';
const institutions=new Set(['fixture-north','fixture-south']);
const aliases=new Map([
 ['fixture-learner-one','Learner One'],
 ['fixture-learner-two','Learner Two'],
 ['fixture-learner-three','Learner Three'],
 ['fixture-learner-four','Learner Four'],
]);
const maximumPoints=1_000_000;

const unavailable=()=>({status:'unavailable',rows:[]});
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);

function scopeFrom(input){
 if(!record(input)||!Object.hasOwn(input,'kind'))return null;
 const keys=Object.keys(input);
 if(input.kind==='overall'&&keys.length===1)return {kind:'overall'};
 if(input.kind==='institution'&&keys.length===2&&Object.hasOwn(input,'institutionId')&&institutions.has(input.institutionId)){
  return {kind:'institution',institutionId:input.institutionId};
 }
 return null;
}

function revisionFor(membership,institutionId){
 if(!record(membership))return null;
 const {active,institutionId:verifiedInstitution,revision}=membership;
 return active===true&&verifiedInstitution===institutionId&&Number.isSafeInteger(revision)&&revision>=0?revision:null;
}

function projectRows(input,institutionId){
 if(!Array.isArray(input)||input.length>aliases.size)return null;
 const output=[],ids=new Set();
 for(const row of input){
  if(!record(row))return null;
  const {id,institutionId:rowInstitution,points}=row;
  const alias=aliases.get(id);
  if(!alias||ids.has(id)||!institutions.has(rowInstitution)||
     (institutionId!==undefined&&rowInstitution!==institutionId)||
     !Number.isSafeInteger(points)||points<0||points>maximumPoints)return null;
  ids.add(id);
  output.push({alias,points});
 }
 output.sort((a,b)=>b.points-a.points||(a.alias<b.alias?-1:a.alias>b.alias?1:0));
 let rank=0;
 return output.map(({alias,points},index)=>{
  if(index===0||output[index-1].points!==points)rank=index+1;
  return {alias,rank,points};
 });
}

export async function projectAliasRanking(options){
 try{
  const {viewer,scope,readRows,loadMembership}=options??{};
  const selected=scopeFrom(scope);
  if(viewer!==fixtureViewer||!selected||typeof readRows!=='function')return unavailable();
  const institutionId=selected.institutionId;
  let revision;
  if(selected.kind==='institution'){
   if(typeof loadMembership!=='function')return unavailable();
   revision=revisionFor(await loadMembership(viewer),institutionId);
   if(revision===null)return unavailable();
  }
  // The reader receives a copy; the original normalized scope remains fixed.
  const rows=projectRows(await readRows({...selected}),institutionId);
  if(rows===null)return unavailable();
  if(selected.kind==='institution'&&revisionFor(await loadMembership(viewer),institutionId)!==revision)return unavailable();
  return {status:'ok',rows};
 }catch{
  return unavailable();
 }
}
