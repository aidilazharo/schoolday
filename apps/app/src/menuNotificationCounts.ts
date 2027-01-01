export const menuCountKeys=['Chats','Games','Calls','Friends'] as const;
export type MenuCountKey=typeof menuCountKeys[number];
export type MenuCounts=Partial<Record<MenuCountKey,number>>;
export function readMenuCounts(data:unknown,account:string):MenuCounts{
 if(!data||typeof data!=='object')return {};
 const v=data as {accountId?:unknown;counts?:unknown};
 if(v.accountId!==account||!v.counts||typeof v.counts!=='object'||Array.isArray(v.counts))return {};
 const counts=v.counts as Record<string,unknown>,out:MenuCounts={};
 for(const key of menuCountKeys){const n=counts[key];if(typeof n==='number'&&Number.isSafeInteger(n)&&n>=0)out[key]=n;}
 return out;
}
export function menuCountLabel(value:number|undefined){return value&&Number.isSafeInteger(value)&&value>0?value>99?'99+':String(value):'';}
