import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const b=JSON.parse(readFileSync(new URL('../.memory/implementation-backlog.json',import.meta.url)));
const output=JSON.parse(execFileSync(process.execPath,[new URL('./backlog.mjs',import.meta.url).pathname],{encoding:'utf8'}));
const byId=new Map(b.tasks.map(t=>[t.id,t]));
assert.equal(output.total,b.tasks.length);
assert.equal(b.policy.autoMerge,true);
for(const id of output.ready){
 const t=byId.get(id);
 assert.equal(t.autoEligible,true);
 assert.ok(['not_started','partial'].includes(t.status));
 assert.notEqual(t.implementationStatus,'acceptance_pending');
 assert.ok(t.dependsOn.every(d=>['verified','released'].includes(byId.get(d).status)));
}
assert.deepEqual(output.acceptancePending,b.tasks.filter(t=>t.implementationStatus==='acceptance_pending').map(t=>t.id));
for(const [platform,id] of [['android','SD-048'],['ios','SD-049']]){
 assert.equal(byId.get(id)?.platform,platform);
}
for(const platform of ['web','android','ios']){
 const expected=output.ready.filter(id=>byId.get(id).platform===platform);
 assert.deepEqual(output.queues[platform],expected);
 const selected=JSON.parse(execFileSync(process.execPath,[new URL('./backlog.mjs',import.meta.url).pathname,'--next','--platform='+platform],{encoding:'utf8'}));
 assert.equal(selected?.id??null,expected[0]??null);
 if(selected)assert.equal(selected.platform,platform);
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
 const tracked=b.tasks.filter(t=>!verified.has(t.id));
 assert.equal(plan.open,tracked.length);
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
assert.deepEqual(storeExcluded.excluded,byId.get('SD-080').status==='verified'||byId.get('SD-080').status==='released'?[]:['SD-080']);
assert.throws(()=>execFileSync(process.execPath,[...planArgs,'--exclude=SD-999'],{encoding:'utf8',stdio:'pipe'}),/Invalid excluded task/);
// Excluding an unfinished direct prerequisite leaves its dependants waiting.
const withoutIdentity=JSON.parse(execFileSync(process.execPath,[...planArgs,'--exclude=SD-001'],{encoding:'utf8'}));
if(!['verified','released'].includes(byId.get('SD-001').status)){
 for(const t of b.tasks.filter(t=>t.dependsOn.includes('SD-001')&&!['verified','released'].includes(t.status))){
  assert.ok(withoutIdentity.blockedByExcluded.some(item=>item.id===t.id));
 }
}
console.log('Parallel dependency waves and exclusions validated');

// Refuse an ambiguous or mistyped plan rather than silently returning work
// that the caller intended to exclude.
for(const [args,message] of [
 [['--parallel-plan','--exlude=SD-080'],/Unknown backlog option/],
 [['--next','--exclude=SD-080'],/requires --parallel-plan/],
 [['--parallel-plan','--next'],/single backlog plan mode/],
 [['--parallel-plan','--platform=web'],/not supported/],
 [['--next','--platform='],/Invalid platform/],
 [['--next','--platform=web','--platform=ios'],/single platform/],
]){
 const result=()=>execFileSync(process.execPath,[planArgs[0],...args],{encoding:'utf8',stdio:'pipe'});
 assert.throws(result,error=>error.status!==0&&error.stdout===''&&message.test(error.stderr));
}
console.log('Backlog planner rejects ignored and ambiguous filters');
