import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scoredBank,practiceBank,scoredQuestion,publicQuestion,answerText} from '../src/quick-quiz.mjs';
test('valid independent practice and scored questions, stable selection and no public answer leakage',()=>{
 const ids=new Set();
 for(const q of [...scoredBank,...practiceBank]){
  assert.ok(!ids.has(q.id));ids.add(q.id);
  assert.equal(new Set(q.options.map(o=>o.id)).size,q.options.length);
  assert.equal(new Set(q.options.map(o=>o.text)).size,q.options.length);
  assert.ok(answerText(q));assert.ok(q.explanation);
  if(q.image){assert.ok(q.image.alt);assert.equal(Buffer.from(q.image.data.split(',')[1],'base64').subarray(0,8).toString('hex'),'89504e470d0a1a0a')}
 }
 for(let i=0;i<scoredBank.length;i++){
  const seed=Buffer.alloc(32);seed.writeUInt32BE(i);
  const q=scoredQuestion(seed);assert.deepEqual(q,scoredQuestion(seed));assert.ok(answerText(q));
  assert.equal('correctAnswer' in publicQuestion(q),false);assert.equal('explanation' in publicQuestion(q),false);
 }
});

import {levels,subjectBank} from '../src/malaysia-quiz-bank.mjs';
test('curriculum practice bank has unique ids, valid answers and year coverage',()=>{assert.equal(levels.length,11);assert.equal(new Set(subjectBank.map(q=>q.id)).size,subjectBank.length);for(const q of subjectBank){assert.ok(q.minLevel>=1&&q.maxLevel<=11&&q.minLevel<=q.maxLevel);assert.equal(new Set(q.options.map(o=>o.text)).size,4);assert.ok(answerText(q));assert.ok(q.explanation)}for(const level of levels){const available=subjectBank.filter(q=>q.minLevel<=level.id&&q.maxLevel>=level.id);for(const name of ['Bahasa Melayu','English','Matematik','Sains'])assert.ok(available.some(q=>q.subject===name));}});
