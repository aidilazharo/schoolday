type TextRow={text:string};
const normalize=(text:string)=>text.normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim();

// One transient index for the currently open conversation. The query is data,
// not a regular expression or SQL. Neither index nor query is persisted.
export function createChatTextSearch<T extends TextRow>(rows:readonly T[]){
 const indexed=rows.map(row=>({row,text:normalize(row.text)}));
 return (query:string):readonly T[]=>{
  const terms=normalize(query.slice(0,160)).split(' ').filter(Boolean).slice(0,12);
  if(!terms.length)return rows;
  return indexed.filter(({text})=>terms.every(term=>text.includes(term))).map(({row})=>row);
 };
}
