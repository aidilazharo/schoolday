// A replay is at most six lane choices. Never trust stored distances or outcomes.
const legs = [
 {place:'Library', question:'7 + 5', lanes:[11,12,13], answer:12},
 {place:'Garden', question:'20 − 8', lanes:[12,14,10], answer:12},
 {place:'Gym', question:'3 × 5', lanes:[8,12,15], answer:15},
 {place:'Hall', question:'16 ÷ 4', lanes:[4,6,8], answer:4},
 {place:'Field', question:'6 × 4', lanes:[20,24,28], answer:24},
 {place:'Track', question:'35 − 17', lanes:[22,17,18], answer:18},
];

export function replayRelay(moves:string|null){
 if(moves===null || moves.length>legs.length || /[^012]/.test(moves))return null;
 let distance=0, feedback='';
 for(let i=0;i<moves.length;i++){
  if(distance>=16)return null;
  const leg=legs[i], correct=leg.lanes[Number(moves[i])]===leg.answer;
  distance+=correct?4:1;
  feedback=(correct?'Sprint! +4 m. ':'Walk. +1 m. ')+leg.question+' = '+leg.answer+'.';
 }
 const rival=moves.length*3;
 const result=distance>=16?(rival>=16?'Tie':'You win'):rival>=16?'Pace team wins':'';
 return {distance:Math.min(distance,16),rival:Math.min(rival,16),feedback,result,next:result?null:legs[moves.length]};
}
