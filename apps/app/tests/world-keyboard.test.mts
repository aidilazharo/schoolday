import test from 'node:test';
import assert from 'node:assert/strict';
import {localWorldDirection} from '../src/worldKeyboard.ts';

test('local World controls accept arrows and WASD',()=>{
 for(const [key,direction] of Object.entries({
  ArrowUp:'up',ArrowLeft:'left',ArrowDown:'down',ArrowRight:'right',
  w:'up',a:'left',s:'down',d:'right',W:'up',
 }))assert.equal(localWorldDirection({key},true),direction,key);
});

test('disabled and multiplayer controls do not consume movement keys',()=>{
 for(const key of ['ArrowUp','ArrowLeft','w','d'])assert.equal(localWorldDirection({key},false),null);
});

test('preserve shortcuts, composition, scrolling and standard button activation',()=>{
 for(const option of ['altKey','ctrlKey','metaKey','shiftKey','isComposing','defaultPrevented']){
  assert.equal(localWorldDirection({key:'ArrowLeft',[option]:true},true),null,option);
 }
 for(const key of ['Tab','Enter',' ','Escape','Home','End','PageDown','Arrow','toString']){
  assert.equal(localWorldDirection({key},true),null,key);
 }
});
