export const chatRenderLimit=50;

// The exclusive end marker is a stable message ID, not an offset from the
// newest message. A live poll therefore cannot move an older page underneath
// the reader. If the anchor was removed, return to the latest available page.
export function chatRenderWindow<T extends {id:string}>(messages: readonly T[], beforeId:string|null){
 const anchor=beforeId===null?-1:messages.findIndex(row=>row.id===beforeId);
 const end=anchor<1?messages.length:anchor;
 const start=Math.max(0,end-chatRenderLimit);
 const nextEnd=end+chatRenderLimit;
 return {
  rows:messages.slice(start,end),
  olderBeforeId:start>0?messages[start].id:null,
  newerBeforeId:nextEnd<messages.length?messages[nextEnd].id:null,
  hasNewer:end<messages.length,
 };
}
