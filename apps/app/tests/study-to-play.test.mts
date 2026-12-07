import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {studyBank} from '../src/studyBank.ts';
test('offline study bank matches shared catalog and every answer is correct',()=>{
 const source=JSON.parse(readFileSync(new URL('../../../shared/study-to-play/quiz.json',import.meta.url),'utf8'));
 assert.deepEqual(studyBank,source);
 assert.deepEqual(source.required,[1,3,5,10]);
 assert.deepEqual(source.minutes,[15,30,60,120]);
 for(const band of source.bands){
  assert.ok(band.questions.length>=10);
  assert.equal(new Set(band.questions.map(q=>q.id)).size,band.questions.length);
  assert.equal(new Set(band.questions.map(q=>q.prompt)).size,band.questions.length);
  for(const q of band.questions){
   if(band.id==='early'){const m=/^(\d+) \+ (\d+) = \?$/.exec(q.prompt);assert.ok(m);assert.equal(Number(m[1])+Number(m[2]),q.answer)}
   else if(band.id==='primary'){const m=/^(\d+) × (\d+) = \?$/.exec(q.prompt);assert.ok(m);assert.equal(Number(m[1])*Number(m[2]),q.answer)}
   else {const m=/^(\d+)x \+ (\d+) = (\d+)\. Find x\.$/.exec(q.prompt);assert.ok(m);assert.equal(Number(m[1])*q.answer+Number(m[2]),Number(m[3]))}
  }
 }
});
