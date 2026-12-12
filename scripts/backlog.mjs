import {readFileSync} from 'node:fs';
const b=JSON.parse(readFileSync(new URL('../.memory/implementation-backlog.json',import.meta.url)));
const ids=new Set(b.tasks.map(t=>t.id)), byId=new Map(b.tasks.map(t=>[t.id,t]));
if(ids.size!==b.tasks.length)throw Error('Duplicate task ID');
const visit=(id,seen=new Set())=>{if(seen.has(id))throw Error('Dependency cycle '+id);for(const d of byId.get(id).dependsOn)visit(d,new Set([...seen,id]))};
for(const t of b.tasks){if(!/^SD-\d{3}$/.test(t.id)||!b.statuses.includes(t.status)||!/^P[0-3]$/.test(t.priority)||!t.acceptance||!Array.isArray(t.evidence)||t.dependsOn.some(d=>!ids.has(d)))throw Error('Invalid task '+t.id);if(['verified','released'].includes(t.status)&&!t.evidence.length)throw Error('Missing evidence '+t.id);visit(t.id)}
const done=t=>['verified','released'].includes(t.status);
const ready=b.tasks.filter(t=>t.autoEligible===true&&t.implementationStatus!=='acceptance_pending'&&t.implementationStatus!=='completed'&&['not_started','partial'].includes(t.status)&&['P0','P1'].includes(t.priority)&&t.dependsOn.every(d=>done(byId.get(d)))).sort((a,b)=>a.priority.localeCompare(b.priority)||a.id.localeCompare(b.id));
const queueFor=t=>t.platform==='android'?'android':t.platform==='ios'?'ios':t.platform==='web'?'web':null;
const queues=Object.fromEntries(['web','android','ios'].map(p=>[p,ready.filter(t=>queueFor(t)===p).map(t=>t.id)]));
const arg=process.argv.find(a=>a.startsWith('--platform='));
const platform=arg?.slice('--platform='.length);
if(platform&&!Object.hasOwn(queues,platform))throw Error('Invalid platform');
const selected=platform?ready.filter(t=>queueFor(t)===platform):ready;
if(process.argv.includes('--implementation-plan')){
 const tasks=b.tasks.filter(t=>t.status==='partial'||t.status==='in_progress'||t.status==='not_started');
 const code=tasks.filter(t=>t.implementationStatus!=='acceptance_pending'&&t.implementationStatus!=='completed');
 const summarize=t=>({id:t.id,title:t.title,status:t.status,priority:t.priority,platform:t.platform,unmetDependencies:t.dependsOn.filter(d=>!done(byId.get(d))),autoEligible:t.autoEligible===true,remaining:t.remaining??t.acceptance});
 const sort=(a,b)=>Number(b.status==='partial')-Number(a.status==='partial')||a.priority.localeCompare(b.priority)||a.id.localeCompare(b.id);
 console.log(JSON.stringify({implementation:code.sort(sort).map(summarize),acceptanceLater:tasks.filter(t=>t.implementationStatus==='acceptance_pending'||t.implementationStatus==='completed').sort(sort).map(summarize),authorizedNow:selected.map(summarize)},null,2));
}
else if(process.argv.includes('--completion-plan')){
 // A read-only acceptance queue, not an authority to change safety gates.
 const partial=b.tasks.filter(t=>t.status==='partial');
 const required=new Set();
 function include(t){if(done(t)||required.has(t.id))return;required.add(t.id);for(const d of t.dependsOn)include(byId.get(d))}
 partial.forEach(include);
 const ordered=[];const remaining=new Set(required);
 while(remaining.size){
  const available=[...remaining].map(id=>byId.get(id)).filter(t=>t.dependsOn.every(d=>!remaining.has(d))).sort((a,b)=>a.priority.localeCompare(b.priority)||Number(b.status==='partial')-Number(a.status==='partial')||a.id.localeCompare(b.id));
  if(!available.length)throw Error('Invalid completion dependency graph');
  for(const t of available){ordered.push(t);remaining.delete(t.id)}
 }
 const items=ordered.map(t=>{
  const unmet=t.dependsOn.filter(d=>!done(byId.get(d)));
  return {id:t.id,title:t.title,priority:t.priority,status:t.status,platform:t.platform,partialTarget:t.status==='partial',unmetDependencies:unmet,
    action:unmet.length?'prerequisites':t.implementationStatus==='acceptance_pending'?'acceptance_review':ready.some(r=>r.id===t.id)?'authorized_implementation':'operator_review',
    acceptance:t.acceptance,remaining:t.remaining??null,evidenceCount:t.evidence.length};
 });
 console.log(JSON.stringify({partialTargets:partial.length,dependencyReady:items.filter(t=>t.partialTarget&&!t.unmetDependencies.length).length,additionalPrerequisites:items.filter(t=>!t.partialTarget).length,items},null,2));
}
else if(process.argv.includes('--next'))console.log(JSON.stringify(selected[0]??null));
else console.log(JSON.stringify({total:b.tasks.length,byStatus:Object.fromEntries(b.statuses.map(s=>[s,b.tasks.filter(t=>t.status===s).length])),ready:selected.map(t=>t.id),queues,acceptancePending:b.tasks.filter(t=>t.implementationStatus==='acceptance_pending').map(t=>t.id)},null,2));
