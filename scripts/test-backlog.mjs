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
