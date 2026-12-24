import test from 'node:test';
import assert from 'node:assert/strict';
import {campusStart,campusBuildings,campusCoins,campusWalkable,stepCampus} from '../src/worldCampus.ts';
const directions=['up','right','down','left'] as const;
test('rendered campus buildings, school and terrain boundaries block the avatar',()=>{
 assert.equal(campusBuildings.length,26);
 assert.ok(campusWalkable(campusStart));
 for(const b of campusBuildings)assert.equal(campusWalkable(b),false);
 for(const p of [{x:9.5,z:0},{x:0,z:-9.5},{x:NaN,z:0},{x:1.1,z:2}])assert.equal(campusWalkable(p),false);
 let current={position:{...campusStart},blocked:false};
 current=stepCampus(current,'right');current=stepCampus(current,'right');
 assert.deepEqual(current.position,{x:-1,z:0});
 current=stepCampus(current,'right');
 assert.deepEqual(current,{position:{x:-1,z:0},blocked:true});
 assert.equal(stepCampus(current,'left').blocked,false);
});
test('all six local markers and the full connected walkable grid are reachable without crossing a mesh',()=>{
 const start={position:{...campusStart},blocked:false};
 const queue=[start],seen=new Set([JSON.stringify(start.position)]);
 for(let i=0;i<queue.length;i++){
  for(const direction of directions){
   const next=stepCampus(queue[i],direction);
   if(next.blocked)continue;
   assert.ok(campusWalkable(next.position));
   const k=JSON.stringify(next.position);if(seen.has(k))continue;
   queue.push(next);seen.add(k);
  }
 }
 for(const [x,z] of campusCoins)assert.ok(seen.has(JSON.stringify({x,z})));
 assert.equal(campusCoins.length,6);
 for(let x=-9;x<=9;x+=.5)for(let z=-9;z<=9;z+=.5)
  if(campusWalkable({x,z}))assert.ok(seen.has(JSON.stringify({x,z})));
});
