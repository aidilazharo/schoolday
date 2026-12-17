import {chatHistoryCursor,parseChatHistoryCursor} from './chat-history.mjs';
import {reactionSelect,visibleToMember} from './room-message-actions.mjs';

export const roomHistoryScope=(room,search)=>'institution-room:'+JSON.stringify([room,search??null]);
export function parseRoomHistoryCursor(digest,room,cursor,search=null){
 return parseChatHistoryCursor(digest,roomHistoryScope(room,search),cursor);
}

const pageSize=50;
export async function readInstitutionHistoryPage(query,{digest,room,userId,before=null,search=null}){
 const args=[userId,room];
 let filter='';
 if(before!==null){
  args.push(before);
  filter+=' AND x.seq<(SELECT seq FROM institution_room_messages WHERE room_id=r.id AND id=$'+args.length+')';
 }
 if(search!==null){
  args.push(search);
  filter+=" AND to_tsvector('simple',s.name||' '||x.body) @@ plainto_tsquery('simple',$"+args.length+")";
 }
 // Apply the same moderation and active membership predicates to every page.
 // A left lateral join distinguishes an empty authorized page from no access.
 const rows=(await query(
  `SELECT a.id,a.name,a.body,a.created,a.sender_id,a.reactions FROM institution_room_members m
  JOIN institution_rooms r ON r.id=m.room_id JOIN institutions i ON i.id=r.institution_id
  LEFT JOIN LATERAL (SELECT x.id,s.name,x.body,x.created,x.sender_id,x.seq${reactionSelect}
    FROM institution_room_messages x JOIN users s ON s.id=x.sender_id
    WHERE x.room_id=r.id AND NOT x.hidden${visibleToMember}${filter}
    ORDER BY x.seq DESC LIMIT ${pageSize+1}) a ON true
  WHERE m.user_id=$1 AND r.id=$2 AND m.active AND r.active AND i.active ORDER BY a.seq DESC`,args)).rows;
 if(!rows.length)return null;
 const visible=rows.filter(row=>row.id!==null);
 const selected=visible.slice(0,pageSize);
 const oldest=selected.at(-1);
 const nextBefore=visible.length>pageSize&&oldest?chatHistoryCursor(digest,roomHistoryScope(room,search),oldest.id):null;
 return {
  messages:selected.reverse().map(row=>({id:row.id,senderName:row.name,own:row.sender_id===userId,text:row.body,created:Number(row.created),reactions:row.reactions??[]})),
  messageActions:true,
  nextBefore,
 };
}
