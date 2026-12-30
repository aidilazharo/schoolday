import {timingSafeEqual} from 'node:crypto';

const messageId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const pageSize=50;
const anchorId=value=>value==='start'||messageId.test(value);
const deltaProof=(digest,conversation,userId,id)=>digest('private-chat-delta-v1',JSON.stringify([conversation,userId,id]));
export function chatDeltaCursor(digest,conversation,userId,id){
  if(!anchorId(id))throw Error('Invalid chat anchor');
  return id+'.'+deltaProof(digest,conversation,userId,id);
}
export function parseChatDeltaCursor(digest,conversation,userId,value){
  const match=/^(start|[0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(value??'');
  if(!match||!anchorId(match[1]))return null;
  const expected=Buffer.from(deltaProof(digest,conversation,userId,match[1]),'hex');
  return timingSafeEqual(Buffer.from(match[2],'hex'),expected)?match[1]:null;
}

const envelope=({id,sender,ciphertext,created})=>({id,sender,ciphertext,created:Number(created)});

export async function readChatDelta(query,{digest,conversation,userId,after}){
  // Keep the global message sequence server-side; clients carry only a
  // signed ID they already saw. An expired anchor requires a new snapshot.
  const seq=after==='start'?'0':(await query('SELECT seq::text AS seq FROM messages WHERE conversation=$1 AND id=$2',[conversation,after])).rows[0]?.seq;
  if(seq===undefined)return null;
  const rows=(await query(`SELECT m.id,m.sender,m.ciphertext,m.created
    FROM messages m JOIN conversations c ON c.id=m.conversation
    WHERE m.conversation=$1 AND c.recipient IS NOT NULL AND (c.creator=$2 OR c.recipient=$2)
      AND m.seq>$3::bigint ORDER BY m.seq ASC LIMIT ${pageSize+1}`,[conversation,userId,seq])).rows;
  const selected=rows.slice(0,pageSize);
  return {messages:selected.map(envelope),nextAfter:chatDeltaCursor(digest,conversation,userId,selected.at(-1)?.id??after),hasMore:rows.length>pageSize};
}

// Native sync starts at the same 200-message window as the legacy endpoint.
// The cursor is anchored to the newest row in this authorization-checked
// snapshot, not a subsequent MAX sequence that could skip a message.
export async function readChatSyncSnapshot(query,{digest,conversation,userId}){
  const rows=(await query(`SELECT m.id,m.sender,m.ciphertext,m.created FROM messages m JOIN conversations c ON c.id=m.conversation
    WHERE m.conversation=$1 AND c.recipient IS NOT NULL AND (c.creator=$2 OR c.recipient=$2)
    ORDER BY m.seq DESC LIMIT 200`,[conversation,userId])).rows;
  const nextAfter=chatDeltaCursor(digest,conversation,userId,rows[0]?.id??'start');
  return {messages:rows.reverse().map(envelope),nextAfter,hasMore:false};
}

const proof=(digest,conversation,id)=>digest('chat-history-cursor',conversation+'|'+id);
export function chatHistoryCursor(digest,conversation,id){
  return id+'.'+proof(digest,conversation,id);
}
export function parseChatHistoryCursor(digest,conversation,value){
  const match=/^([0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(value??'');
  if(!match||!messageId.test(match[1]))return null;
  const expected=Buffer.from(proof(digest,conversation,match[1]),'hex');
  return timingSafeEqual(Buffer.from(match[2],'hex'),expected)?match[1]:null;
}

export async function readChatHistoryPage(query,{digest,conversation,userId,before=null}){
  // The cursor is not authorization. Recheck current conversation membership
  // in the SQL that returns the user's ciphertext.
  const filter=before===null?'':' AND m.seq<(SELECT seq FROM messages WHERE conversation=$1 AND id=$3)';
  const args=before===null?[conversation,userId]:[conversation,userId,before];
  const rows=(await query(`SELECT m.id,m.sender,m.ciphertext,m.created FROM messages m JOIN conversations c ON c.id=m.conversation WHERE m.conversation=$1 AND c.recipient IS NOT NULL AND (c.creator=$2 OR c.recipient=$2)${filter} ORDER BY m.seq DESC LIMIT ${pageSize+1}`,args)).rows;
  const selected=rows.slice(0,pageSize);
  const oldest=selected.at(-1);
  const nextBefore=rows.length>pageSize&&messageId.test(oldest?.id??'')?chatHistoryCursor(digest,conversation,oldest.id):null;
  // Anchor the forward feed to this same snapshot, not a later MAX(seq) read.
  const delta=before===null?{nextAfter:chatDeltaCursor(digest,conversation,userId,selected[0]?.id??'start'),hasMore:false}:{};
  return {messages:selected.reverse().map(envelope),nextBefore,...delta};
}
