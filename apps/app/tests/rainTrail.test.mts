import assert from 'node:assert/strict';
import test from 'node:test';
import {rainStop} from '../src/rainTrail.ts';

test('both routes return to the pond and all detours explain the misconception',()=>{
  for(const branch of ['stream','soil']){
    let stop='pond';
    for(const expected of ['sky','cloud','hill',branch,'home']){
      const scene=rainStop(stop)!;
      const choice=scene.choices.find(c=>'next' in c && c.next===expected);
      assert.ok(choice && 'next' in choice);
      if(stop!=='hill') assert.ok(scene.choices.some(c=>'hint' in c && c.hint.length>0));
      stop=choice.next;
    }
    assert.deepEqual(rainStop(stop)?.choices,[]);
  }
});

test('only exact known checkpoints reopen',()=>{
  for(const invalid of [null,'','pond ','POND','valueOf','__proto__','pond'.repeat(500),'{}','soil\n']){
    assert.equal(rainStop(invalid),null);
  }
});
