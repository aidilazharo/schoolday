import {timingSafeEqual} from 'node:crypto';

const messageId=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const pageSize=50;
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
  const filter=before===null?'':' AND m.seq<(SELECT seq FROM messages WHERE conversation=$1 AND id=$3::uuid)';
  const args=before===null?[conversation,userId]:[conversation,userId,before];
  const rows=(await query(`SELECT m.id,m.sender,m.ciphertext,m.created FROM messages m JOIN conversations c ON c.id=m.conversation WHERE m.conversation=$1 AND c.recipient IS NOT NULL AND (c.creator=$2 OR c.recipient=$2)${filter} ORDER BY m.seq DESC LIMIT ${pageSize+1}`,args)).rows;
  const selected=rows.slice(0,pageSize);
  const oldest=selected.at(-1);
  const nextBefore=rows.length>pageSize&&messageId.test(oldest?.id??'')?chatHistoryCursor(digest,conversation,oldest.id):null;
  return {messages:selected.reverse().map(({id,sender,ciphertext,created})=>({id,sender,ciphertext,created:Number(created)})),nextBefore};
}
