// The joined metadata grant is deliberately NOT the live Room model. It
// cannot carry permissions, messages or discovery data. Only the authenticated
// grant endpoint can renew the local display window.
export type JoinedMetadataOwner={base:string;account:string;sessionExpiry:number;instance:string};
export type JoinedMetadataClock={wall:number;mono:number};
export type JoinedRoomMetadata=Readonly<{id:string;name:string;kind:string;institutionId:string;institutionName:string;institutionKind:string;logoKey:'sk'|'smk'|'um'|null}>;
type Entry=Readonly<{revision:string;room:JoinedRoomMetadata}>;
export type JoinedMetadataGrant=Readonly<{
 owner:Readonly<JoinedMetadataOwner>;scope:string;issuedAt:number;
 received:Readonly<JoinedMetadataClock>;deadlineWall:number;deadlineMono:number;
 entries:readonly Entry[];
}>;
const maxAge=75_000,limit=200,clockTolerance=2000;
const revisionPattern=/^[a-f0-9]{64}$/;
const roomPattern=/^[A-Za-z0-9_-]{1,100}$/;
const institutionPattern=/^[A-Za-z0-9_-]{1,160}$/;
const institutions=new Set(['kindergarten','school','university','college']);
const kinds=new Set(['wall','class','course','club','research','staff','administration','support','standard','form','subject','faculty','department','programme','teacher','parent','alumni']);
function invalid():never{throw Error('Invalid joined-room metadata grant')}
function exact(value:unknown,keys:readonly string[]):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||keys.some(k=>!Object.hasOwn(value,k)))return invalid();
 return value as Record<string,unknown>;
}
function text(value:unknown,limit:number):value is string{return typeof value==='string'&&value.trim().length>0&&value.length<=limit&&!/[\p{Cc}\p{Cf}]/u.test(value)}
function revision(value:unknown):value is string{return typeof value==='string'&&revisionPattern.test(value)}
function revisions(value:unknown):string[]{
 if(!Array.isArray(value)||value.length>limit||!value.every(revision)||new Set(value).size!==value.length)return invalid();
 return value;
}
function room(value:unknown):JoinedRoomMetadata{
 const r=exact(value,['id','name','kind','institutionId','institutionName','institutionKind','logoKey']);
 if(typeof r.id!=='string'||!roomPattern.test(r.id)||!text(r.name,120)||typeof r.kind!=='string'||!kinds.has(r.kind)
  ||typeof r.institutionId!=='string'||!institutionPattern.test(r.institutionId)||!text(r.institutionName,160)||typeof r.institutionKind!=='string'||!institutions.has(r.institutionKind)
  ||!(r.logoKey===null||r.logoKey==='sk'||r.logoKey==='smk'||r.logoKey==='um'))return invalid();
 return Object.freeze({id:r.id,name:r.name,kind:r.kind,institutionId:r.institutionId,institutionName:r.institutionName,institutionKind:r.institutionKind,logoKey:r.logoKey});
}
function epoch(value:unknown):value is number{return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0}
function validClock(v:JoinedMetadataClock){return epoch(v.wall)&&Number.isFinite(v.mono)&&v.mono>=0}
function elapsed(start:JoinedMetadataClock,end:JoinedMetadataClock){
 if(!validClock(start)||!validClock(end)||end.wall<start.wall||end.mono<start.mono||Math.abs((end.wall-start.wall)-(end.mono-start.mono))>clockTolerance)return null;
 return Math.max(end.wall-start.wall,end.mono-start.mono);
}
function validOwner(owner:JoinedMetadataOwner){
 return !!owner.base&&typeof owner.account==='string'&&owner.account.length>0&&owner.account.length<=160&&!!owner.instance&&epoch(owner.sessionExpiry);
}
function sameOwner(a:JoinedMetadataOwner,b:JoinedMetadataOwner){
 return a.base===b.base&&a.account===b.account&&a.sessionExpiry===b.sessionExpiry&&a.instance===b.instance;
}
export function isJoinedMetadataGrantUsable(owner:JoinedMetadataOwner,grant:JoinedMetadataGrant|null,now:JoinedMetadataClock):grant is JoinedMetadataGrant{
 return !!grant&&validOwner(owner)&&sameOwner(owner,grant.owner)&&elapsed(grant.received,now)!==null&&now.wall<owner.sessionExpiry
  &&now.wall<grant.deadlineWall&&now.mono<grant.deadlineMono;
}
export function visibleJoinedRoomMetadata(owner:JoinedMetadataOwner,grant:JoinedMetadataGrant|null,now:JoinedMetadataClock):JoinedRoomMetadata[]{
 return isJoinedMetadataGrantUsable(owner,grant,now)?grant.entries.map(e=>e.room):[];
}
export function knownJoinedRoomRevisions(owner:JoinedMetadataOwner,grant:JoinedMetadataGrant|null,now:JoinedMetadataClock):string[]{
 return isJoinedMetadataGrantUsable(owner,grant,now)?grant.entries.map(e=>e.revision):[];
}
// Caller must compare the storage generation and current authenticated session
// before saving the result. A document instance is never reused after restart.
export function applyJoinedRoomGrant(owner:JoinedMetadataOwner,prior:JoinedMetadataGrant|null,value:unknown,start:JoinedMetadataClock,end:JoinedMetadataClock):JoinedMetadataGrant{
 if(!validOwner(owner)||elapsed(start,end)===null||end.wall>=owner.sessionExpiry)return invalid();
 const v=exact(value,['schema','account','scope','issuedAt','serverTime','expiresAt','order','upserts','tombstones']);
 if(v.schema!==1||v.account!==owner.account||!revision(v.scope)||!epoch(v.issuedAt)||!epoch(v.serverTime)||!epoch(v.expiresAt)
  ||v.serverTime<v.issuedAt||v.expiresAt<=v.serverTime||v.expiresAt-v.issuedAt>maxAge)return invalid();
 const ttl=Math.min(v.expiresAt-v.issuedAt,owner.sessionExpiry-start.wall);
 const deadlineWall=start.wall+ttl,deadlineMono=start.mono+ttl;
 if(ttl<=0||end.wall>=deadlineWall||end.mono>=deadlineMono||!Number.isSafeInteger(deadlineWall))return invalid();
 if(prior&&sameOwner(owner,prior.owner)&&(start.wall<prior.received.wall||start.mono<prior.received.mono||v.issuedAt<=prior.issuedAt))return invalid();
 const previous=isJoinedMetadataGrantUsable(owner,prior,start)?prior:null;
 const known=new Map((previous?.entries??[]).map(e=>[e.revision,e]));
 const order=revisions(v.order),tombstones=revisions(v.tombstones),wanted=new Set(order);
 if(!Array.isArray(v.upserts)||v.upserts.length>limit)return invalid();
 const upserts=new Map<string,Entry>();
 for(const raw of v.upserts){
  const entry=exact(raw,['revision','room']);
  if(!revision(entry.revision)||!wanted.has(entry.revision)||upserts.has(entry.revision)||known.has(entry.revision))return invalid();
  upserts.set(entry.revision,Object.freeze({revision:entry.revision,room:room(entry.room)}));
 }
 // A new session scope must have a full fresh replacement and retire every
 // previously known revision. Do not allow stale entries across scope changes.
 const sameScope=previous?.scope===v.scope;
 if(!sameScope&&order.some(id=>known.has(id)))return invalid();
 const expected=[...known.keys()].filter(key=>!wanted.has(key));
 if(tombstones.length!==expected.length||tombstones.some(key=>!known.has(key)||wanted.has(key)))return invalid();
 const ids=new Set<string>();
 const entries=order.map(id=>{
  const entry=upserts.get(id)??(sameScope?known.get(id):undefined);
  if(!entry||ids.has(entry.room.id))return invalid();
  ids.add(entry.room.id);return entry;
 });
 return Object.freeze({owner:Object.freeze({...owner}),scope:v.scope,issuedAt:v.issuedAt,received:Object.freeze({...end}),deadlineWall,deadlineMono,entries:Object.freeze(entries)});
}

// Encrypted local records are not capabilities. Validate their shape again and
// never restore another document instance after a browser restart.
export function restoreJoinedMetadataGrant(owner:JoinedMetadataOwner,value:unknown):JoinedMetadataGrant{
 const v=exact(value,['owner','scope','issuedAt','received','deadlineWall','deadlineMono','entries']);
 const scope=exact(v.owner,['base','account','sessionExpiry','instance']);
 const received=exact(v.received,['wall','mono']);
 if(!validOwner(owner)||scope.base!==owner.base||scope.account!==owner.account||scope.sessionExpiry!==owner.sessionExpiry||scope.instance!==owner.instance
  ||!revision(v.scope)||!epoch(v.issuedAt)||!epoch(received.wall)||typeof received.mono!=='number'||!Number.isFinite(received.mono)||received.mono<0
  ||!epoch(v.deadlineWall)||typeof v.deadlineMono!=='number'||!Number.isFinite(v.deadlineMono)
  ||v.deadlineWall<=received.wall||v.deadlineWall>owner.sessionExpiry||v.deadlineWall-received.wall>maxAge
  ||v.deadlineMono<=received.mono||v.deadlineMono-received.mono>maxAge
  ||!Array.isArray(v.entries)||v.entries.length>limit)return invalid();
 const ids=new Set<string>(),revs=new Set<string>();
 const entries=v.entries.map(raw=>{
  const entry=exact(raw,['revision','room']);
  if(!revision(entry.revision)||revs.has(entry.revision))return invalid();
  const data=room(entry.room);if(ids.has(data.id))return invalid();
  revs.add(entry.revision);ids.add(data.id);return Object.freeze({revision:entry.revision,room:data});
 });
 return Object.freeze({owner:Object.freeze({...owner}),scope:v.scope,issuedAt:v.issuedAt,received:Object.freeze({wall:received.wall,mono:received.mono}),deadlineWall:v.deadlineWall,deadlineMono:v.deadlineMono,entries:Object.freeze(entries)});
}
