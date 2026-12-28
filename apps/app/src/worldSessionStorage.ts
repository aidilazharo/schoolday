import {useRef} from 'react';

// Each mounted activity belongs to one verified session. Never read a
// previous account's browser saves or remove them on logout.
export function useWorldSessionStorage(){
 const entries=useRef(new Map<string,string>());
 return {
  getItem:(key:string)=>entries.current.get(key)??null,
  setItem:(key:string,value:string)=>{entries.current.set(key,value)},
  removeItem:(key:string)=>{entries.current.delete(key)}
 };
}
