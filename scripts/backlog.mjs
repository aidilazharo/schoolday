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
if(process.argv.includes('--next'))console.log(JSON.stringify(selected[0]??null));
else console.log(JSON.stringify({total:b.tasks.length,byStatus:Object.fromEntries(b.statuses.map(s=>[s,b.tasks.filter(t=>t.status===s).length])),ready:selected.map(t=>t.id),queues,acceptancePending:b.tasks.filter(t=>t.implementationStatus==='acceptance_pending').map(t=>t.id)},null,2));
