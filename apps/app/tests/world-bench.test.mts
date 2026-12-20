import test from 'node:test';
import assert from 'node:assert/strict';
import {frameStats,shouldRender,benchmarkPosition,sampleBatteryPercent} from '../src/worldBench.ts';
test('frame statistics use elapsed frame time and ignore invalid data',()=>{assert.deepEqual(frameStats([20,20,20,20,NaN,0]),{frames:4,averageFps:50,p95Ms:20});assert.equal(frameStats([]).averageFps,0)});
test('cap and visibility gate',()=>{assert.equal(shouldRender(20,0,30,true),false);assert.equal(shouldRender(34,0,30,true),true);assert.equal(shouldRender(1000,0,60,false),false)});
test('benchmark route remains within campus',()=>{for(let i=0;i<60;i++){const p=benchmarkPosition(i);assert.ok(Math.abs(p.x)<=6&&Math.abs(p.z)<=5)}});


test('optional battery samples time out and do not coerce invalid readings',async()=>{
 assert.equal(await sampleBatteryPercent(()=>new Promise(()=>{}),1),null);
 assert.equal(await sampleBatteryPercent(()=>{throw Error('Not available')}),null);
 assert.equal(await sampleBatteryPercent(()=>undefined),null);
 for(const value of [{level:-.1,charging:false},{level:1.1,charging:false},{level:NaN,charging:false},{level:1,charging:true},{level:.4}])
  assert.equal(await sampleBatteryPercent(async()=>value),null);
 assert.equal(await sampleBatteryPercent(async()=>({level:0,charging:false})),0);
 assert.equal(await sampleBatteryPercent(async()=>({level:.505,charging:false})),51);
});
