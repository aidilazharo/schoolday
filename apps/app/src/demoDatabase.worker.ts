// Fictional SQLite workspace only. The production app never imports this worker.
import {openDatabase,samples,accountById,channels,nickname,points,login,saveNickname,wallAction} from './database';
import {createDemoWorkerSession} from './demoWorkerSession';
import {readDemoWorkspace,readDemoWall,readDemoCalendar,readDemoGroup,readDemoGuardian,readDemoGate,readDemoDrafts,readDemoFeatures,resolveDemoIdentity} from './demoWorkspaceRead';
import {parseDemoWorkspaceAction,performDemoWorkspaceAction} from './demoWorkspaceActions';

const scope=self as unknown as {
 onmessage:((event:MessageEvent<unknown>)=>void)|null;
 postMessage(message:unknown):void;
};
const session=createDemoWorkerSession(()=>openDatabase(()=>scope.postMessage({type:'demo-snapshot-committed'})));

scope.onmessage=event=>{
 const message=event.data;
 if(!message||typeof message!=='object'||!('id'in message)||typeof message.id!=='number'||!('op'in message))return;
 const {id,op}=message;
 const run=async()=>{
  if(op==='reopen'){await session.reopen();return true}
  if(op==='close'){await session.close();return true}
  if(op==='samples')return session.use(samples);
  if(op==='workspace'&&'account'in message&&typeof message.account==='string'){
   const account=message.account;
   return session.use(db=>readDemoWorkspace(db,account));
  }
  if(op==='login'&&'email'in message&&'password'in message&&typeof message.email==='string'&&typeof message.password==='string'){
   const {email,password}=message;
   return session.use(async db=>(await login(db,email,password))??null);
  }
  if(op==='saveNickname'&&'account'in message&&'value'in message&&typeof message.account==='string'&&typeof message.value==='string'){
   const {account,value}=message;
   return session.use(async db=>{
    const user=accountById(db,account);
    if(!user)throw Error('Demo account not found');
    await saveNickname(db,user,value);
    return true;
   });
  }
  if(op==='wall'&&'account'in message&&'channel'in message&&typeof message.account==='string'&&typeof message.channel==='string'){
   const {account,channel}=message;
   return session.use(db=>readDemoWall(db,account,channel));
  }
  if(op==='wallAction'&&'account'in message&&'channel'in message&&'action'in message&&'body'in message&&'postId'in message&&
     typeof message.account==='string'&&typeof message.channel==='string'&&typeof message.body==='string'&&typeof message.postId==='string'){
   const {account,channel,action,body,postId}=message;
   if(action!=='post'&&action!=='comment'&&action!=='like'&&action!=='accept'&&action!=='ban')throw Error('Unsupported wall action');
   return session.use(async db=>{
    const user=accountById(db,account);
    if(!user)throw Error('Demo account not found');
    await wallAction(db,user,channel,action,body,postId);
    return true;
   });
  }
  if(op==='resolveIdentity'&&'token'in message&&typeof message.token==='string'){
   const token=message.token;return session.use(db=>resolveDemoIdentity(db,token));
  }
  if('account'in message&&typeof message.account==='string'){
   const account=message.account;
   if(op==='calendar'&&'role'in message&&typeof message.role==='string'){
    const role=message.role;return session.use(db=>readDemoCalendar(db,account,role));
   }
   if(op==='group'&&'channel'in message&&typeof message.channel==='string'){
    const channel=message.channel;return session.use(db=>readDemoGroup(db,account,channel));
   }
   if(op==='guardian'&&'child'in message&&typeof message.child==='string'){
    const child=message.child;return session.use(db=>readDemoGuardian(db,account,child));
   }
   if(op==='features'&&'guardianContext'in message&&typeof message.guardianContext==='boolean'){
    const guardianContext=message.guardianContext;return session.use(db=>readDemoFeatures(db,account,guardianContext));
   }
   if(op==='gate')return session.use(db=>readDemoGate(db,account));
   if(op==='drafts'&&'kind'in message&&typeof message.kind==='string'){
    const kind=message.kind;return session.use(db=>readDemoDrafts(db,account,kind));
   }
   if(op==='workspaceAction'&&'action'in message){
    const action=parseDemoWorkspaceAction(message.action);
    if(action)return session.use(db=>performDemoWorkspaceAction(db,account,action));
   }
  }
  if(op==='accountSummary'&&'account'in message&&typeof message.account==='string'){
   const account=message.account;
   return session.use(db=>{
    const user=accountById(db,account);
    return user?{user,channels:channels(db,user),nickname:nickname(db,user),points:points(db,user)}:null;
   });
  }
  throw Error('Unsupported demo database operation');
 };
 void run().then(
  value=>scope.postMessage({id,ok:true,value}),
  ()=>scope.postMessage({id,ok:false,error:'Demo database operation failed'}),
 ).catch(()=>{ /* The worker owner may already have terminated its channel. */ });
};
