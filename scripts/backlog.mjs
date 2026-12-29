import {readFileSync} from 'node:fs';
const b=JSON.parse(readFileSync(new URL('../.memory/implementation-backlog.json',import.meta.url)));
const ids=new Set(b.tasks.map(t=>t.id)), byId=new Map(b.tasks.map(t=>[t.id,t]));
if(ids.size!==b.tasks.length)throw Error('Duplicate task ID');
for(const t of b.tasks){
 if(!/^SD-\d{3}$/.test(t.id)||!b.statuses.includes(t.status)||!/^P[0-3]$/.test(t.priority)||!t.acceptance||
    !Array.isArray(t.evidence)||!Array.isArray(t.dependsOn)||t.dependsOn.some(d=>!ids.has(d)))throw Error('Invalid task '+t.id);
 if(['verified','released'].includes(t.status)&&!t.evidence.length)throw Error('Missing evidence '+t.id);
}
// A completed visit can be reused across every dependent. An edge to an
// active visit is still a cycle, including in a disconnected component.
const checkingDependencies=new Set(),checkedDependencies=new Set();
function visit(id){
 if(checkedDependencies.has(id))return;
 if(checkingDependencies.has(id))throw Error('Dependency cycle '+id);
 checkingDependencies.add(id);
 for(const dependency of byId.get(id).dependsOn)visit(dependency);
 checkingDependencies.delete(id);
 checkedDependencies.add(id);
}
for(const id of ids)visit(id);
const done=t=>['verified','released'].includes(t.status);
const developmentDone=t=>done(t)||(b.policy.mainIntegrationBeforeRelease===true&&
 ['closed_unverified','partial','implemented'].includes(t.status)&&t.implementationStatus==='completed'&&
 t.evidence.some(v=>typeof v==='string'&&v.trim()));
const closed=t=>t.status==='closed_unverified';
const openTask=t=>!done(t)&&!closed(t);
const closedWithoutVerification=b.tasks.filter(closed).map(t=>t.id);
const supportedPlatforms=new Set(['web','android','ios','api']);
const taskPlatforms=t=>{
 const value=t.automationPlatforms??t.automationPlatform??t.platform??'';
 if(Array.isArray(value))return [...supportedPlatforms].filter(p=>value.includes(p));
 if(typeof value!=='string')return [];
 const text=value.toLowerCase();
 if(text.trim()==='all')return [...supportedPlatforms];
 return [...supportedPlatforms].filter(p=>new RegExp(p==='android'?'\\b(android|native)\\b':p==='ios'?'\\b(ios|native)\\b':p==='api'?'\\b(api|server)\\b':'\\bweb\\b').test(text));
};
const nextPlatform=t=>{const platforms=taskPlatforms(t);return platforms.find(p=>!Object.hasOwn(t.autoImplementation?.platforms??{},p))??(t.implementationStatus==='acceptance_pending'?platforms[0]:undefined)};
const runnerBlockers=t=>[
 ...(nextPlatform(t)?[]:['platform_out_of_scope']),
 ...(t.implementationStatus==='completed'?['implementation_completed']:[]),
 ...(['not_started','partial','in_progress','closed_unverified'].includes(t.status)?[]:['status_not_queued']),
 ...(t.dependsOn.every(d=>developmentDone(byId.get(d)))?[]:['prerequisites_unverified']),
];
// Keep a blocked partial task's unfinished prerequisites in the same
// completion-first queue without making any unmet dependency eligible.
const partialPrerequisites=new Set();
function markPartialPrerequisites(t){
 for(const id of t.dependsOn){
  const dep=byId.get(id);
  if(developmentDone(dep)||partialPrerequisites.has(id))continue;
  partialPrerequisites.add(id);
  markPartialPrerequisites(dep);
 }
}
for(const t of b.tasks.filter(t=>t.status==='partial'&&!developmentDone(t)))markPartialPrerequisites(t);
const workRank=t=>t.status==='in_progress'?0:t.status==='partial'||partialPrerequisites.has(t.id)?1:2;
const ready=b.tasks.filter(t=>!runnerBlockers(t).length).sort((a,b)=>workRank(a)-workRank(b)||a.priority.localeCompare(b.priority)||a.id.localeCompare(b.id));
const queues=Object.fromEntries([...supportedPlatforms].map(p=>[p,ready.filter(t=>nextPlatform(t)===p).map(t=>t.id)]));
const args=process.argv.slice(2);
const modes=['--next','--implementation-plan','--completion-plan','--parallel-plan','--internal-plan','--preparation-plan'];
const requestedModes=args.filter(a=>modes.includes(a)||a.startsWith('--explain='));
const platforms=args.filter(a=>a.startsWith('--platform='));
const exclusions=args.filter(a=>a.startsWith('--exclude='));
if(args.length!==requestedModes.length+platforms.length+exclusions.length)throw Error('Unknown backlog option');
if(requestedModes.length>1)throw Error('Choose a single backlog plan mode');
const mode=requestedModes[0]?.startsWith('--explain=')?'--explain':requestedModes[0];
if(platforms.length>1)throw Error('Choose a single platform');
const platform=platforms[0]?.slice('--platform='.length);
if(platform!==undefined&&!Object.hasOwn(queues,platform))throw Error('Invalid platform');
if(platform!==undefined&&['--completion-plan','--parallel-plan','--internal-plan','--explain'].includes(mode))throw Error('--platform is not supported for this plan');
if(exclusions.length&&!['--parallel-plan','--preparation-plan'].includes(mode))throw Error('--exclude requires --parallel-plan or --preparation-plan');
if(mode==='--preparation-plan'&&!exclusions.length)throw Error('--preparation-plan requires --exclude with active task IDs');
const selected=platform?ready.filter(t=>nextPlatform(t)===platform):ready;
if(mode==='--preparation-plan'){
 // Preparing another candidate must not integrate or publish it. Exclude
 // the active candidate and any unfinished dependency chain that intersects it.
 const excluded=new Set(exclusions.flatMap(a=>a.slice('--exclude='.length).split(',')));
 for(const id of excluded)if(!ids.has(id))throw Error('Invalid excluded task '+id);
 const touchesActive=new Map();
 function intersects(t){
  if(excluded.has(t.id))return true;
  if(developmentDone(t))return false;
  if(!touchesActive.has(t.id))touchesActive.set(t.id,t.dependsOn.some(id=>intersects(byId.get(id))));
  return touchesActive.get(t.id);
 }
 const candidates=selected.filter(t=>!intersects(t));
 console.log(JSON.stringify({mode:'preparation_only',excluded:[...excluded],integrationAllowed:false,
  candidates:candidates.map(t=>({id:t.id,title:t.title,priority:t.priority,status:t.status,platform:nextPlatform(t)}))},null,2));
}
else if(mode==='--parallel-plan'||mode==='--internal-plan'){
 const internal=mode==='--internal-plan';
 const approval=internal?b.internalDevelopment:undefined;
 const allowed=approval?.allowedClosedPrerequisites??[];
 if(internal&&approval&&(approval.approvedBy!=='owner'||approval.scope!=='manual_internal_development_and_tests_only'||
  !Array.isArray(allowed)||new Set(allowed).size!==allowed.length||allowed.some(id=>!ids.has(id))))
  throw Error('Invalid internal development approval');
 // A deferred closure can unblock manual implementation planning only.
 // A reopened task is an ordinary unfinished prerequisite again.
 const deferred=new Set(allowed.filter(id=>closed(byId.get(id))));
 // Reports dependencies, not permission to run a task or publish. Existing
 // runner eligibility and authorization are deliberately not changed.
 const requestedExclusions=new Set(exclusions.flatMap(a=>a.slice('--exclude='.length).split(',')));
 for(const id of requestedExclusions)if(!ids.has(id))throw Error('Invalid excluded task '+id);
 const exclude=new Set([...requestedExclusions,...closedWithoutVerification.filter(id=>!deferred.has(id))]);
 const order=(a,b)=>a.priority.localeCompare(b.priority)||a.id.localeCompare(b.id);
 const open=b.tasks.filter(openTask).sort(order);
 const finished=new Set([...b.tasks.filter(done).map(t=>t.id),...deferred]);
 const waiting=new Map(open.filter(t=>!exclude.has(t.id)).map(t=>[t.id,t]));
 const followUnverified=new Map();
 function deferredPrerequisites(id){
  const task=byId.get(id);
  if(done(task))return [];
  if(!followUnverified.has(id)){
   const upstream=new Set(task.dependsOn.flatMap(deferredPrerequisites));
   if(deferred.has(id))upstream.add(id);
   followUnverified.set(id,[...upstream].sort());
  }
  return followUnverified.get(id);
 }
 const summarize=t=>({id:t.id,title:t.title,status:t.status,priority:t.priority,
  unmetDependencies:t.dependsOn.filter(id=>!done(byId.get(id))),
  ...(internal?{deferredVerificationPrerequisites:deferredPrerequisites(t.id)}:{}),
  action:internal&&t.status==='blocked'?'blocked':t.status==='in_progress'?'already_in_progress':t.implementationStatus==='acceptance_pending'?'acceptance_review':internal?'internal_development_review':ready.includes(t)?'runner_eligible':'operator_review'});
 const waves=[];
 while(waiting.size){
  const wave=[...waiting.values()].filter(t=>t.dependsOn.every(d=>finished.has(d)));
  if(!wave.length)break;
  // Mark the whole current wave only after selection, so dependants land
  // strictly in a later wave. Future waves are projections, not active work.
  waves.push(wave.map(summarize));
  for(const t of wave){waiting.delete(t.id);finished.add(t.id)}
 }
 const readyNow=waves.shift()??[];
 // Use the actual tracker, not the projected waves: a related task is only
 // newly ready once every other prerequisite is already complete.
 const unlocksIfVerified=Object.fromEntries(readyNow.map(({id})=>[id,
  open.filter(t=>!exclude.has(t.id)&&t.dependsOn.includes(id)&&
   t.dependsOn.every(dep=>dep===id||done(byId.get(dep)))).map(t=>t.id)]));
 // Keep the reasons tied to the real tracker, not the projected waves.
 // Verified dependencies satisfy an edge even when the caller excludes them.
 const exclusionsById=new Map();
 function excludedPrerequisites(id){
  const task=byId.get(id);
  if(done(task))return [];
  if(!exclusionsById.has(id)){
   const upstream=new Set(task.dependsOn.flatMap(excludedPrerequisites));
   if(exclude.has(id))upstream.add(id);
   exclusionsById.set(id,[...upstream].sort());
  }
  return exclusionsById.get(id);
 }
 const blockedByExcluded=[...waiting.values()].map(t=>({...summarize(t),excludedPrerequisites:excludedPrerequisites(t.id)}));
 if(internal){
  console.log(JSON.stringify({mode:'manual_internal_development_only',open:open.length,
   deferredClosedPrerequisites:[...deferred],readyForInternalReview:readyNow,
   afterInternalPrerequisites:waves,blockedByUnapprovedClosure:blockedByExcluded},null,2));
 }else console.log(JSON.stringify({open:open.length,closedWithoutVerification,excluded:open.filter(t=>requestedExclusions.has(t.id)).map(t=>t.id),
  readyNow,unlocksIfVerified,afterDependencies:waves,blockedByExcluded},null,2));
}
else if(mode==='--implementation-plan'){
 const tasks=b.tasks.filter(t=>t.status==='partial'||t.status==='in_progress'||t.status==='not_started');
 const code=tasks.filter(t=>t.implementationStatus!=='acceptance_pending'&&t.implementationStatus!=='completed');
 const summarize=t=>({id:t.id,title:t.title,status:t.status,priority:t.priority,platform:t.platform,unmetDependencies:t.dependsOn.filter(d=>!developmentDone(byId.get(d))),remaining:t.remaining??t.acceptance});
 const sort=(a,b)=>Number(b.status==='partial')-Number(a.status==='partial')||a.priority.localeCompare(b.priority)||a.id.localeCompare(b.id);
 console.log(JSON.stringify({implementation:code.sort(sort).map(summarize),acceptanceLater:tasks.filter(t=>t.implementationStatus==='acceptance_pending'||t.implementationStatus==='completed').sort(sort).map(summarize),authorizedNow:selected.map(summarize)},null,2));
}
else if(mode==='--completion-plan'){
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
    action:closed(t)?'closed_unverified':unmet.length?'prerequisites':t.implementationStatus==='acceptance_pending'?'acceptance_review':ready.some(r=>r.id===t.id)?'authorized_implementation':'operator_review',
    acceptance:t.acceptance,remaining:t.remaining??null,evidenceCount:t.evidence.length};
 });
 console.log(JSON.stringify({partialTargets:partial.length,dependencyReady:items.filter(t=>t.partialTarget&&!t.unmetDependencies.length).length,additionalPrerequisites:items.filter(t=>!t.partialTarget).length,items},null,2));
}
else if(mode==='--explain'){
 // Read-only: report why this exact task can or cannot advance, without
 // adding it to a runner queue or changing authorization.
 const id=requestedModes[0].slice('--explain='.length),task=byId.get(id);
 if(!task)throw Error('Invalid explained task '+id);
 const order=(a,b)=>a.priority.localeCompare(b.priority)||a.id.localeCompare(b.id);
 const unmet=t=>t.dependsOn.filter(d=>!done(byId.get(d)));
 const summarize=t=>({id:t.id,title:t.title,status:t.status,priority:t.priority,platform:t.platform});
 const action=t=>done(t)?'complete':ready.includes(t)?'runner_eligible':closed(t)?'closed_unverified':unmet(t).length?'prerequisites':
  t.status==='blocked'?'blocked':t.status==='in_progress'?'already_in_progress':
  ['acceptance_pending','completed'].includes(t.implementationStatus)?'acceptance_review':
  ready.includes(t)?'runner_eligible':'operator_review';
 const seen=new Set(),unfinishedPrerequisites=[];
 function addPrerequisite(t){
  if(done(t)||seen.has(t.id))return;
  seen.add(t.id);
  t.dependsOn.map(d=>byId.get(d)).sort(order).forEach(addPrerequisite);
  unfinishedPrerequisites.push({...summarize(t),action:action(t),unmetDependencies:unmet(t),runnerBlockers:runnerBlockers(t)});
 }
 task.dependsOn.map(d=>byId.get(d)).sort(order).forEach(addPrerequisite);
 const directDependants=b.tasks.filter(t=>openTask(t)&&t.dependsOn.includes(id)).sort(order);
 console.log(JSON.stringify({
  ...summarize(task),action:action(task),runnerBlockers:runnerBlockers(task),acceptance:task.acceptance,remaining:task.remaining??null,...(closed(task)?{closure:task.closure}:{}),
  developmentPrerequisitesRemaining:task.dependsOn.filter(d=>!developmentDone(byId.get(d))),
  directPrerequisites:task.dependsOn.map(d=>summarize(byId.get(d))),
  unfinishedPrerequisites,
  directDependants:directDependants.map(t=>({...summarize(t),otherUnmetDependencies:unmet(t).filter(d=>d!==id)})),
  unlocksIfVerified:done(task)?[]:directDependants.filter(t=>unmet(t).every(d=>d===id)).map(t=>t.id),
 },null,2));
}
else if(mode==='--next')console.log(JSON.stringify(selected[0]??null));
else console.log(JSON.stringify({total:b.tasks.length,open:b.tasks.filter(openTask).length,closedWithoutVerification,byStatus:Object.fromEntries(b.statuses.map(s=>[s,b.tasks.filter(t=>t.status===s).length])),ready:selected.map(t=>t.id),queues,acceptancePending:b.tasks.filter(t=>t.implementationStatus==='acceptance_pending').map(t=>t.id)},null,2));
