import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const b=JSON.parse(readFileSync(new URL('../.memory/implementation-backlog.json',import.meta.url)));
const output=JSON.parse(execFileSync(process.execPath,[new URL('./backlog.mjs',import.meta.url).pathname],{encoding:'utf8'}));
const byId=new Map(b.tasks.map(t=>[t.id,t]));
assert.equal(output.total,b.tasks.length);
const isClosed=t=>t.status==='closed_unverified';
const closureIds=b.tasks.filter(isClosed).map(t=>t.id);
assert.deepEqual(output.closedWithoutVerification,closureIds);
assert.equal(output.open,b.tasks.filter(t=>!['verified','released','closed_unverified'].includes(t.status)).length);
for(const t of b.tasks.filter(isClosed)){
 assert.equal(t.closure.verification,'not_performed');

}
assert.equal(b.policy.autoMerge,true);
for(const id of output.ready){
 const t=byId.get(id);
 assert.ok(['not_started','partial','in_progress','closed_unverified'].includes(t.status));
 assert.notEqual(t.implementationStatus,'completed');
 assert.ok(t.dependsOn.every(d=>{
  const dep=byId.get(d);
  return ['verified','released'].includes(dep.status)||(b.policy.mainIntegrationBeforeRelease===true&&
   ['closed_unverified','partial','implemented'].includes(dep.status)&&dep.implementationStatus==='completed'&&
   dep.evidence.some(v=>typeof v==='string'&&v.trim()));
 }));
}
assert.deepEqual(output.acceptancePending,b.tasks.filter(t=>t.implementationStatus==='acceptance_pending').map(t=>t.id));
for(const [platform,id] of [['android','SD-048'],['ios','SD-049']]){
 assert.equal(byId.get(id)?.platform,platform);
}
for(const platform of ['web','android','ios','api']){
 const selected=JSON.parse(execFileSync(process.execPath,[new URL('./backlog.mjs',import.meta.url).pathname,'--next','--platform='+platform],{encoding:'utf8'}));
 assert.equal(selected?.id??null,output.queues[platform][0]??null);
}
assert.equal(b.policy.platformCandidateValidation,true);
assert.equal(b.policy.platformCiRepair,true);
console.log('Schoolday backlog automation policy validated');

const completion=JSON.parse(execFileSync(process.execPath,[new URL('./backlog.mjs',import.meta.url).pathname,'--completion-plan'],{encoding:'utf8'}));
assert.equal(completion.partialTargets,b.tasks.filter(t=>t.status==='partial').length);
assert.deepEqual(completion.items.filter(t=>t.partialTarget).map(t=>t.id).sort(),b.tasks.filter(t=>t.status==='partial').map(t=>t.id).sort());
const positions=new Map(completion.items.map((t,i)=>[t.id,i]));
for(const item of completion.items){
 assert.ok(!['verified','released'].includes(item.status));
 for(const d of item.unmetDependencies)assert.ok(positions.has(d)&&positions.get(d)<positions.get(item.id));
 if(item.action==='authorized_implementation')assert.ok(output.ready.includes(item.id));
}
assert.equal(completion.dependencyReady,completion.items.filter(t=>t.partialTarget&&!t.unmetDependencies.length).length);
console.log('Partial completion dependency plan validated');

const planArgs=[new URL('./backlog.mjs',import.meta.url).pathname,'--parallel-plan'];
const allParallel=JSON.parse(execFileSync(process.execPath,planArgs,{encoding:'utf8'}));
const storeExcluded=JSON.parse(execFileSync(process.execPath,[...planArgs,'--exclude=SD-080'],{encoding:'utf8'}));
for(const plan of [allParallel,storeExcluded]){
 const verified=new Set(b.tasks.filter(t=>['verified','released'].includes(t.status)).map(t=>t.id));
 const tracked=b.tasks.filter(t=>!verified.has(t.id)&&!isClosed(t));
 assert.equal(plan.open,tracked.length);
 assert.deepEqual(plan.closedWithoutVerification,closureIds);
 assert.deepEqual(Object.keys(plan.unlocksIfVerified),plan.readyNow.map(x=>x.id));
 for(const item of plan.readyNow){
  const expected=tracked.filter(t=>!plan.excluded.includes(t.id)&&t.dependsOn.includes(item.id)&&
   t.dependsOn.every(dep=>dep===item.id||verified.has(dep))).map(t=>t.id).sort();
  assert.deepEqual([...plan.unlocksIfVerified[item.id]].sort(),expected);
 }
 const ids=[];
 for(const [index,wave] of [plan.readyNow,...plan.afterDependencies].entries()){
  for(const item of wave){
   assert.ok(byId.get(item.id).dependsOn.every(d=>verified.has(d)));
   if(index===0)assert.deepEqual(item.unmetDependencies,[]);
   if(item.action==='runner_eligible')assert.ok(output.ready.includes(item.id));
   ids.push(item.id);
  }
  for(const t of wave)verified.add(t.id);
 }
 assert.deepEqual([...ids,...plan.excluded,...plan.blockedByExcluded.map(t=>t.id)].sort(),tracked.map(t=>t.id).sort());
}
assert.deepEqual(storeExcluded.excluded,['verified','released','closed_unverified'].includes(byId.get('SD-080').status)?[]:['SD-080']);
assert.throws(()=>execFileSync(process.execPath,[...planArgs,'--exclude=SD-999'],{encoding:'utf8',stdio:'pipe'}),/Invalid excluded task/);
// Excluding an unfinished direct prerequisite leaves its dependants waiting.
const withoutIdentity=JSON.parse(execFileSync(process.execPath,[...planArgs,'--exclude=SD-001'],{encoding:'utf8'}));
if(!['verified','released'].includes(byId.get('SD-001').status)){
 for(const t of b.tasks.filter(t=>t.dependsOn.includes('SD-001')&&!['verified','released','closed_unverified'].includes(t.status))){
  assert.ok(withoutIdentity.blockedByExcluded.some(item=>item.id===t.id));
 }
}
// Follow unfinished edges forward from each exclusion. A verified
// prerequisite is already satisfied even when its ID was passed to --exclude.
const excludeIds=['SD-001','SD-002','SD-004','SD-080'];
const multiExcluded=JSON.parse(execFileSync(process.execPath,[...planArgs,'--exclude='+excludeIds.join(',')],{encoding:'utf8'}));
const unfinished=b.tasks.filter(t=>!['verified','released'].includes(t.status));
function expectedBlocked(exclusions){
 const skip=new Set([...exclusions,...closureIds]),expected=new Map();
 for(const id of [...skip].sort().filter(id=>unfinished.some(t=>t.id===id))){
  const affected=new Set([id]);
  let size;
  do{
   size=affected.size;
   for(const t of unfinished)if(t.dependsOn.some(d=>affected.has(d)))affected.add(t.id);
  }while(affected.size!==size);
  for(const dependant of affected){
   if(skip.has(dependant))continue;
   const causes=expected.get(dependant)??[];
   causes.push(id);expected.set(dependant,causes);
  }
 }
 return Object.fromEntries(expected);
}
assert.deepEqual(Object.fromEntries(multiExcluded.blockedByExcluded.map(t=>[t.id,t.excludedPrerequisites])),expectedBlocked(excludeIds));
assert.deepEqual(Object.fromEntries(allParallel.blockedByExcluded.map(t=>[t.id,t.excludedPrerequisites])),expectedBlocked([]));
console.log('Parallel dependency waves and exclusions validated');

const internalPlanArgs=[planArgs[0],'--internal-plan'];
const internal=JSON.parse(execFileSync(process.execPath,internalPlanArgs,{encoding:'utf8'}));
const planned=[internal.readyForInternalReview,...internal.afterInternalPrerequisites].flat();
assert.equal(internal.mode,'manual_internal_development_only');
assert.deepEqual([...planned,...internal.blockedByUnapprovedClosure].map(t=>t.id).sort(),
 b.tasks.filter(t=>!['verified','released','closed_unverified'].includes(t.status)).map(t=>t.id).sort());
assert.ok(planned.every(t=>t.action!=='runner_eligible'));
for(const item of planned){
 assert.deepEqual(item.unmetDependencies,byId.get(item.id).dependsOn.filter(id=>!['verified','released'].includes(byId.get(id).status)));
 const strictBlockers=allParallel.blockedByExcluded.find(t=>t.id===item.id)?.excludedPrerequisites??[];
 assert.deepEqual(item.deferredVerificationPrerequisites,strictBlockers.filter(id=>internal.deferredClosedPrerequisites.includes(id)));
}
console.log('Internal development view retains unresolved verification and leaves runner eligibility unchanged');

// Refuse an ambiguous or mistyped plan rather than silently returning work
// that the caller intended to exclude.
for(const [args,message] of [
 [['--parallel-plan','--exlude=SD-080'],/Unknown backlog option/],
 [['--next','--exclude=SD-080'],/requires --parallel-plan/],
 [['--parallel-plan','--next'],/single backlog plan mode/],
 [['--parallel-plan','--platform=web'],/not supported/],
 [['--internal-plan','--platform=web'],/not supported/],
 [['--internal-plan','--exclude=SD-001'],/requires --parallel-plan/],
 [['--next','--platform='],/Invalid platform/],
 [['--next','--platform=web','--platform=ios'],/single platform/],
]){
 const result=()=>execFileSync(process.execPath,[planArgs[0],...args],{encoding:'utf8',stdio:'pipe'});
 assert.throws(result,error=>error.status!==0&&error.stdout===''&&message.test(error.stderr));
}
console.log('Backlog planner rejects ignored and ambiguous filters');

// The per-task view must agree with the tracker and leave runner eligibility untouched.
const explain=id=>JSON.parse(execFileSync(process.execPath,[planArgs[0],'--explain='+id],{encoding:'utf8'}));
const complete=t=>['verified','released'].includes(t.status);
for(const id of ['SD-001','SD-002','SD-025','SD-048','SD-049']){
 const task=byId.get(id),view=explain(id);
 assert.equal(view.id,id);
 assert.equal(view.acceptance,task.acceptance);
 assert.deepEqual(view.directPrerequisites.map(t=>t.id),task.dependsOn);
 assert.ok(view.unfinishedPrerequisites.every(t=>!complete(byId.get(t.id))));
 const prerequisites=new Set();
 function collect(taskId){
  const item=byId.get(taskId);
  if(complete(item)||prerequisites.has(taskId))return;
  prerequisites.add(taskId);
  for(const parent of item.dependsOn)collect(parent);
 }
 for(const parent of task.dependsOn)collect(parent);
 assert.deepEqual(view.unfinishedPrerequisites.map(t=>t.id).sort(),[...prerequisites].sort());
 const position=new Map(view.unfinishedPrerequisites.map((t,i)=>[t.id,i]));
 for(const item of view.unfinishedPrerequisites){
  for(const parent of item.unmetDependencies)assert.ok(position.get(parent)<position.get(item.id));
 }
 const downstream=b.tasks.filter(t=>!complete(t)&&!isClosed(t)&&t.dependsOn.includes(id));
 assert.deepEqual(view.directDependants.map(t=>t.id).sort(),downstream.map(t=>t.id).sort());
 const unlocks=complete(task)?[]:downstream.filter(t=>t.dependsOn.every(d=>d===id||complete(byId.get(d)))).map(t=>t.id);
 assert.deepEqual(view.unlocksIfVerified.sort(),unlocks.sort());
 if(complete(task))assert.equal(view.action,'complete');
 else if(output.ready.includes(id))assert.equal(view.action,'runner_eligible');
 else if(isClosed(task)){assert.equal(view.action,'closed_unverified');assert.deepEqual(view.closure,task.closure)}
 else if(task.dependsOn.some(d=>!complete(byId.get(d))))assert.equal(view.action,'prerequisites');
 else if(task.status==='in_progress')assert.equal(view.action,'already_in_progress');
 else if(task.status==='blocked')assert.equal(view.action,'blocked');
 else if(['acceptance_pending','completed'].includes(task.implementationStatus))assert.equal(view.action,'acceptance_review');
 else assert.equal(view.action,'operator_review');
}
for(const [args,error] of [
 [['--explain=SD-999'],/Invalid explained task/],
 [['--explain='],/Invalid explained task/],
 [['--explain=SD-001','--next'],/single backlog plan mode/],
 [['--explain=SD-001','--platform=web'],/not supported/],
 [['--explain=SD-001','--exclude=SD-002'],/--exclude requires/],
]){
 assert.throws(()=>execFileSync(process.execPath,[planArgs[0],...args],{encoding:'utf8',stdio:'pipe'}),error);
}
assert.deepEqual(JSON.parse(execFileSync(process.execPath,[planArgs[0]],{encoding:'utf8'})),output);
console.log('Single-task blocker and downstream explanation validated');

// Use a temporary tracker so every eligibility branch is exercised even
// when the live tracker happens to have no currently eligible work.
const fixtureDir=mkdtempSync(join(tmpdir(),'schoolday-backlog-eligibility-'));
try{
 mkdirSync(join(fixtureDir,'scripts'));mkdirSync(join(fixtureDir,'.memory'));
 const script=join(fixtureDir,'scripts','backlog.mjs');
 copyFileSync(planArgs[0],script);
 const task=(id,overrides={})=>({id,title:id,status:'not_started',priority:'P1',platform:'web',
  acceptance:'Synthetic fixture',autoEligible:true,evidence:[],dependsOn:[],...overrides});
 const tasks=[
  task('SD-001'),
  task('SD-002',{autoEligible:false}),
  task('SD-003',{implementationStatus:'acceptance_pending'}),
  task('SD-004',{status:'in_progress'}),
  task('SD-005',{priority:'P2'}),
  task('SD-006',{dependsOn:['SD-002','SD-007']}),
  task('SD-007',{status:'verified',implementationStatus:'completed',evidence:['Synthetic check']}),
  task('SD-008',{implementationStatus:'completed',autoEligible:false,priority:'P3',dependsOn:['SD-006']}),
  task('SD-009',{platform:'API + native + web',priority:'P0'}),
  task('SD-010',{platform:'web-preview',priority:'P0'}),
  task('SD-011',{platform:'android'}),
  task('SD-012',{platform:'ios'}),
  task('SD-013',{status:'closed_unverified',closure:{verification:'not_performed',previousStatus:'partial',outstandingChecks:['real_device']}}),
  task('SD-014',{dependsOn:['SD-013']}),
  task('SD-015',{dependsOn:['SD-014']}),
  task('SD-016',{status:'closed_unverified',closure:{verification:'not_performed',previousStatus:'partial',outstandingChecks:['real_device']}}),
  task('SD-017',{dependsOn:['SD-016']}),
  task('SD-018',{dependsOn:['SD-014','SD-017']}),

 ];
 writeFileSync(join(fixtureDir,'.memory','implementation-backlog.json'),JSON.stringify({...b,internalDevelopment:{...b.internalDevelopment,allowedClosedPrerequisites:['SD-013']},tasks}));
 const run=(...args)=>JSON.parse(execFileSync(process.execPath,[script,...args],{encoding:'utf8'}));
 assert.deepEqual(run().ready,['SD-004','SD-009','SD-010','SD-001','SD-002','SD-003','SD-011','SD-012','SD-013','SD-016','SD-005']);
 assert.deepEqual(run().queues,{web:['SD-004','SD-009','SD-010','SD-001','SD-002','SD-003','SD-013','SD-016','SD-005'],android:['SD-011'],ios:['SD-012'],api:[]});
 assert.equal(run('--next').id,'SD-004');
 assert.equal(run('--next','--platform=web').id,'SD-004');
 assert.equal(run('--next','--platform=android').id,'SD-011');
 assert.equal(run('--next','--platform=ios').id,'SD-012');
 assert.deepEqual(run('--implementation-plan').authorizedNow.map(t=>t.id),['SD-004','SD-009','SD-010','SD-001','SD-002','SD-003','SD-011','SD-012','SD-013','SD-016','SD-005']);
 const manifest=run('--parallel-plan');
 assert.deepEqual(run().closedWithoutVerification,['SD-013','SD-016']);
 assert.deepEqual(manifest.closedWithoutVerification,['SD-013','SD-016']);
 assert.equal(manifest.readyNow.some(t=>t.id==='SD-013'||t.id==='SD-014'),false);
 assert.deepEqual(manifest.blockedByExcluded.find(t=>t.id==='SD-014').excludedPrerequisites,['SD-013']);
 assert.equal(run('--explain=SD-013').action,'runner_eligible');
 assert.deepEqual(run('--explain=SD-014').unfinishedPrerequisites.map(t=>[t.id,t.action]),[['SD-013','runner_eligible']]);

 const development=run('--internal-plan');
 assert.deepEqual(development.deferredClosedPrerequisites,['SD-013']);
 const child=development.readyForInternalReview.find(t=>t.id==='SD-014');
 assert.deepEqual(child.unmetDependencies,['SD-013']);
 assert.deepEqual(child.deferredVerificationPrerequisites,['SD-013']);
 assert.equal(child.action,'internal_development_review');
 assert.equal(development.readyForInternalReview.some(t=>t.id==='SD-013'||t.id==='SD-015'||t.id==='SD-017'),false);
 assert.deepEqual(development.afterInternalPrerequisites.flat().find(t=>t.id==='SD-015').deferredVerificationPrerequisites,['SD-013']);
 assert.deepEqual(development.blockedByUnapprovedClosure.find(t=>t.id==='SD-018').excludedPrerequisites,['SD-016']);
 assert.deepEqual(development.blockedByUnapprovedClosure.find(t=>t.id==='SD-018').deferredVerificationPrerequisites,['SD-013']);
 assert.deepEqual(run('--explain=SD-014').runnerBlockers,['prerequisites_unverified']);
 assert.ok(run('--completion-plan').items.every(t=>t.id!=='SD-013'||t.status==='closed_unverified'));

 for(const id of ['SD-009','SD-010']){
  assert.equal(manifest.readyNow.find(t=>t.id===id)?.action,'runner_eligible');
  assert.equal(run('--explain='+id).action,'runner_eligible');
 }
 for(const [id,expected] of [
  ['SD-001',[]],['SD-002',[]],['SD-003',[]],
  ['SD-004',[]],['SD-005',[]],
  ['SD-006',['prerequisites_unverified']],['SD-007',['implementation_completed','status_not_queued']],
  ['SD-008',['implementation_completed','prerequisites_unverified']],
  ['SD-009',[]],['SD-010',[]],
  ['SD-011',[]],['SD-012',[]],
 ]){
  const view=run('--explain='+id);
  assert.deepEqual(view.runnerBlockers,expected);
  if(id==='SD-008')assert.deepEqual(view.unfinishedPrerequisites.map(t=>[t.id,t.runnerBlockers]),[
   ['SD-002',[]],['SD-006',['prerequisites_unverified']],
  ]);
 }
 const tracker=join(fixtureDir,'.memory','implementation-backlog.json');
 const approved=b.internalDevelopment;
 writeFileSync(tracker,JSON.stringify({...b,internalDevelopment:{...approved,allowedClosedPrerequisites:['SD-999']},tasks}));
 assert.throws(()=>execFileSync(process.execPath,[script,'--internal-plan'],{encoding:'utf8',stdio:'pipe'}),/Invalid internal development approval/);
 const reopened=tasks.map(t=>t.id==='SD-013'?{...t,status:'partial'}:t);
 writeFileSync(tracker,JSON.stringify({...b,internalDevelopment:{...approved,allowedClosedPrerequisites:['SD-013']},tasks:reopened}));
 const reopenedPlan=run('--internal-plan');
 assert.deepEqual(reopenedPlan.deferredClosedPrerequisites,[]);
 assert.ok(reopenedPlan.readyForInternalReview.some(t=>t.id==='SD-013'));
 assert.ok(!reopenedPlan.readyForInternalReview.some(t=>t.id==='SD-014'));
 // A low-priority unfinished partial and its prerequisite must precede
 // unrelated P0 work, but neither can bypass dependency eligibility.
 const partialTasks=tasks.map(t=>t.id==='SD-005'?{...t,status:'partial',priority:'P3',dependsOn:['SD-002']}:t.id==='SD-011'?{...t,status:'partial',priority:'P3'}:t);
 writeFileSync(tracker,JSON.stringify({...b,tasks:partialTasks}));
 const ranked=run().ready;
 assert.deepEqual(ranked.slice(0,3),['SD-004','SD-002','SD-011']);
 assert.ok(!ranked.includes('SD-005'));
 const prepared=run('--preparation-plan','--exclude=SD-004,SD-002');
 assert.equal(prepared.integrationAllowed,false);
 assert.equal(prepared.candidates[0].id,'SD-011');
 assert.ok(prepared.candidates.every(t=>!['SD-004','SD-002','SD-005','SD-006'].includes(t.id)));
 assert.deepEqual(run('--preparation-plan','--platform=android','--exclude=SD-004').candidates.map(t=>t.id),['SD-011']);
 assert.throws(()=>execFileSync(process.execPath,[script,'--preparation-plan'],{encoding:'utf8',stdio:'pipe'}),/requires --exclude/);
 assert.throws(()=>execFileSync(process.execPath,[script,'--preparation-plan','--exclude=SD-999'],{encoding:'utf8',stdio:'pipe'}),/Invalid excluded task/);

}finally{rmSync(fixtureDir,{recursive:true,force:true})}
console.log('Automatic runner eligibility reasons match the read-only planner');

// A repeated diamond has many paths but only a small number of tasks.
// Keep the fixture separate from the repository tracker.
const dependencyDir=mkdtempSync(join(tmpdir(),'schoolday-backlog-dependencies-'));
try{
 mkdirSync(join(dependencyDir,'scripts'));mkdirSync(join(dependencyDir,'.memory'));
 const script=join(dependencyDir,'scripts','backlog.mjs');
 copyFileSync(planArgs[0],script);
 const file=join(dependencyDir,'.memory','implementation-backlog.json');
 const taskId=n=>'SD-'+String(n).padStart(3,'0');
 const tasks=Array.from({length:52},(_,i)=>({
  id:taskId(i+1),title:'Synthetic task '+(i+1),priority:'P1',status:'partial',platform:'web',
  acceptance:'Synthetic fixture only',evidence:[],
  dependsOn:i===0?[]:i===1?[taskId(i)]:[taskId(i),taskId(i-1)],
 }));
 const save=()=>writeFileSync(file,JSON.stringify({...b,tasks:tasks.toReversed()}));
 const run=(...args)=>JSON.parse(execFileSync(process.execPath,[script,...args],{encoding:'utf8',timeout:8000,stdio:'pipe'}));
 save();
 const view=run('--explain=SD-052');
 assert.deepEqual(view.unfinishedPrerequisites.map(task=>task.id),tasks.slice(0,-1).map(task=>task.id));
 tasks[0].dependsOn=['SD-052'];
 save();
 assert.throws(()=>run('--next'),error=>error.status!==0&&/Dependency cycle SD-\d{3}/.test(error.stderr));
 tasks[0].dependsOn=['SD-999'];
 save();
 assert.throws(()=>run('--next'),error=>error.status!==0&&/Invalid task SD-001/.test(error.stderr));
 tasks[0].dependsOn='SD-052';
 save();
 assert.throws(()=>run('--next'),error=>error.status!==0&&/Invalid task SD-001/.test(error.stderr)&&!error.stderr.includes('TypeError'));
}finally{rmSync(dependencyDir,{recursive:true,force:true})}
console.log('Shared dependency paths, cycles and missing prerequisites validated');

// Exercise exact task/publication-marker reconciliation in synthetic Git histories.
execFileSync("python3",[new URL("./test-task-release-report.py",import.meta.url).pathname],{stdio:"inherit",timeout:30000});
