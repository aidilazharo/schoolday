import {test} from 'node:test';
import assert from 'node:assert/strict';
import {releaseAllows} from '../src/releaseScope.ts';
test('pilot defers calls, games, kiosk, mesh and community voting without removing development features',()=>{
 for(const id of ['Calls','Classroom','Games','Gate','Offline']) {
  assert.equal(releaseAllows('module',id,true),false);
  assert.equal(releaseAllows('module',id,false),true);
 }
 for(const id of ['Chats','Quiz','QuizDraft','Rewards','Profile','FamilyControls','Calendar','Institutions','Safety'])assert.ok(releaseAllows('module',id,true));
 assert.ok(!releaseAllows('channel','support-sk',true));
 assert.ok(releaseAllows('channel','school',true));
 assert.ok(!releaseAllows('wallAction','ban',true));
 assert.ok(!releaseAllows('wallAction','accept',true));
 assert.ok(releaseAllows('wallAction','like',true));
 assert.ok(!releaseAllows('memberAction','Ban member',true));
 assert.ok(!releaseAllows('group','election',true));
 assert.ok(releaseAllows('group','members',true));
});
