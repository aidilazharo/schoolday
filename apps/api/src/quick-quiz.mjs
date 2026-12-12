// Versioned general knowledge scored and non-rewarded practice banks.
import {generalScored,generalPractice} from './malaysia-quiz-bank.mjs';
export const bankVersion=2;
export const scoredBank=generalScored;
export const practiceBank=generalPractice;
export function scoredQuestion(seed){
 const q=scoredBank[seed.readUInt32BE(0)%scoredBank.length];
 const options=q.options.slice();
 for(let i=options.length-1;i>0;i--){const j=seed[4+i]%(i+1);[options[i],options[j]]=[options[j],options[i]]}
 return {...q,options};
}
export function publicQuestion(q){const {correctAnswer,explanation,...visible}=q;return visible}
export function answerText(q){return q.options.find(o=>o.id===q.correctAnswer).text}
