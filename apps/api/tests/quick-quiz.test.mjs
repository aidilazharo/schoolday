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
