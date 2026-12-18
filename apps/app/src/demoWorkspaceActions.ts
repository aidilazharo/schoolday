import type {Database} from 'sql.js';
import {
 accountById,featureAction,saveAdultConsent,createCalendarEvent,saveCalendarRsvp,saveGateGrant,saveGatePolicy,saveWorkspaceDraft,voteGroupBan,
} from './database';

type ActionDescriptions={
 calendarCreate:[role:string,channel:string,title:string,details:string,start:number,end:number];
 calendarRsvp:[role:string,event:string,response:string];
 guardianPolicy:[child:string,mask:number,minutes:number];
 gateGrant:[policy:string,question:string,answer:number];
 workspaceDraft:[kind:string,title:string,details:string];
 groupBan:[channel:string,target:string,reason:string];
 feature:[kind:string,target:string,amount:number,value:string];
 adultConsent:[parent:string,adult:string,kind:string];
};
export type DemoWorkspaceAction={
 [K in keyof ActionDescriptions]:{kind:K;args:ActionDescriptions[K]}
}[keyof ActionDescriptions];
const inputShapes={
 calendarCreate:['string','string','string','string','number','number'],
 calendarRsvp:['string','string','string'],
 guardianPolicy:['string','number','number'],
 gateGrant:['string','string','number'],
 workspaceDraft:['string','string','string'],
 groupBan:['string','string','string'],
 feature:['string','string','number','string'],
 adultConsent:['string','string','string'],
} as const satisfies Record<keyof ActionDescriptions,readonly ('string'|'number')[]>;

export function parseDemoWorkspaceAction(data:unknown):DemoWorkspaceAction|null{
 if(!data||typeof data!=='object'||!('kind'in data)||typeof data.kind!=='string'||
    !Object.hasOwn(inputShapes,data.kind)||!('args'in data)||!Array.isArray(data.args))return null;
 const {args,kind}=data;
 const shape=inputShapes[kind as keyof ActionDescriptions];
 if(args.length!==shape.length)return null;
 // Check every parameter position, including sparse arrays.
 if(!shape.every((type,i)=>typeof args[i]===type&&(type!=='number'||Number.isSafeInteger(args[i]))))return null;
 return {kind,args} as DemoWorkspaceAction;
}

export async function performDemoWorkspaceAction(db:Database,account:string,action:DemoWorkspaceAction){
 const user=accountById(db,account);
 if(!user)throw Error('Demo account not found');
 switch(action.kind){
 case 'calendarCreate':await createCalendarEvent(db,user,...action.args);break;
 case 'calendarRsvp':await saveCalendarRsvp(db,user,...action.args);break;
 case 'guardianPolicy':await saveGatePolicy(db,user,...action.args);break;
 case 'gateGrant':await saveGateGrant(db,user,...action.args);break;
 case 'workspaceDraft':await saveWorkspaceDraft(db,user,...action.args);break;
 case 'groupBan':await voteGroupBan(db,user,...action.args);break;
 case 'feature':await featureAction(db,user,...action.args);break;
 case 'adultConsent':await saveAdultConsent(db,user,...action.args);break;
 }
 return true;
}
