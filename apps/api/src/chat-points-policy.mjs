import {readFileSync} from 'node:fs';
const policy=JSON.parse(readFileSync(new URL('../content/chat-points-policy.json',import.meta.url),'utf8'));
export function chatPointsQuote(action){
 if(typeof action!=='string'||!Object.hasOwn(policy.actions,action))throw Error('Unknown chat action');
 const item=policy.actions[action];
 if(item.chargeable===true)return {action,chargeable:true,points:item.points,policyVersion:policy.version,settlementEnabled:false};
 if(item.points!==0)throw Error('Invalid free action policy');
 return {action,chargeable:false,points:0,policyVersion:policy.version,settlementEnabled:false};
}
