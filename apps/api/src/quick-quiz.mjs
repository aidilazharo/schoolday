// Versioned, curated quick quiz bank. Keep existing IDs/content stable within a version.
// Practice content is deliberately separate from the points-awarding bank.
const triangle={data:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAUAAAACgCAIAAADywSLLAAADOElEQVR42u3awU3DQBBA0bC1UARtUCRnblTAgSLoxVyRkJDATuK/+/4dEdbzNKyVh23bLpKaDUcgASwJYEkASwBLAlgSwJIAlgCWBLAkgCWAJQEsCWBJAEsASwJYEsCSAJYAVqDHp2eHALDCehkGWO3dyzDAav/nzDDAat97GQZYVb0MAywJYN1w/b6/vVjCACusl2GA1b76ugwDrJje74v35xJmGGA19DIMsNp6GQZYbb0MA6y2XoYBVlsvwwCrrZdhgNXWyzDAOkv/07v/ZwWw9q7f/QJ90RJgVfUyDLDudvWd7DcK4IX0Hnt99UILYFX1Mgyw2noZBlhtvQwDrLZehgFWWy/DAKutl2GAdXVLE/9eATzP+r2vIl/SAlhVvQwDrF1XX59WAFc9nOcK6oUWwKrqZRhgtfUyDLDaehkGWG29DAOstl6GAVZbL8MA09vWyzDAauutf3KAdcz6rRvwRUuA6b0wLIB7V19/rwCuTvNMF0gvtACml2EBTC/DAItehgGmdy29DANML8MCmF6GAdZVp9lfLYAD63flOfYlLYDpZVgA3+nqK2cFcHUird9fzoFhgOllGGDRyzDA9NLLMMD0MiyA6WUYYNHLMMD0imGAa7Mo5wZwYP2awmMNW8IA08swwDJVThvgiefJ+r3qZZhhgOllGGB66WUYYHrFMMD0MiyA6WUYYHrFMMDVeZIzBziwfk3SeQxbwgDTyzDAy1x95UkBXJ0J6/e0l2GGAaaXYYDpFcMA0yuGAaaXYYDpFcMA0yuGAaZXDAP892mQpwZwYP2ag5kMr7aEB70YMAxw9eorzxrg6hO1fie+DC9ieNArhgGmVwwDTK8YBphehhcxPOgVwwDTK4YBvu0TlScOcGD90svwrEt40CuGAT7v1VeaeE7G3E/F+tXcL7QGvWIYYHrFMMD0iuF1ANOrxQ0PesVw1/CgVwx3DQ96xXDX8Jj4eUjTz8zDtm0TrF/pqD4/Xm1gelWtNWPDyUrdSRvOVOrO23CaUnfqei+xJCXvwJIAlgCWBLAkgCWAJQEsCWBJAEsASwJYEsCSAJYAlgSwJIAlgCUBLAlgSQBLAEsCWBLAki5fsE8rc0t3eMsAAAAASUVORK5CYII=",alt:"Outline of a triangle (not to scale)."};
const question=(id,subject,prompt,choices,correctIndex,explanation,image)=>({
 id,subject,prompt,options:choices.map((text,i)=>({id:String(i+1),text})),
 correctAnswer:String(correctIndex+1),explanation,...(image?{image}:{})
});
export const bankVersion=1;
export const scoredBank=[
 question("s1","Mathematics","What is 12 × 7?",["72","84","96","78"],1,"12 groups of 7 equal 84."),
 question("s2","Mathematics","What is the sum of the interior angles of this shape?",["90°","180°","270°","360°"],1,"The three interior angles of a triangle always add to 180°.",triangle),
 question("s3","Science","Which part of a plant absorbs most water from the soil?",["Flower","Stem","Roots","Fruit"],2,"Roots absorb water and dissolved minerals from soil."),
 question("s4","Mathematics","Which fraction is equivalent to 0.75?",["1/2","1/4","2/3","3/4"],3,"0.75 is 75/100, which simplifies to 3/4."),
 question("s5","Science","Which change turns water vapour into liquid water?",["Melting","Freezing","Condensation","Evaporation"],2,"Condensation occurs when water vapour cools and changes to liquid."),
 question("s6","English","Choose the correct past tense of 'go'.",["Goed","Went","Going","Gone"],1,"Went is the simple past tense of go."),
 question("s7","Mathematics","A rectangle is 8 cm long and 5 cm wide. What is its area?",["13 cm²","26 cm²","40 cm²","80 cm²"],2,"Area = length × width = 8 × 5 = 40 cm²."),
 question("s8","Science","Which planet is closest to the Sun?",["Earth","Mars","Venus","Mercury"],3,"Mercury has the closest orbit to the Sun.")
];
export const practiceBank=[
 question("p1","Mathematics","What is 9 + 6?",["12","13","15","16"],2,"9 + 6 = 15."),
 question("p2","Mathematics","Two angles of this triangle measure 45° and 65°. What is the third angle?",["60°","70°","80°","90°"],1,"180° − 45° − 65° = 70°.",triangle),
 question("p3","Science","Which material is attracted to a magnet?",["Paper","Glass","Iron","Wood"],2,"Iron is ferromagnetic."),
 question("p4","English","Which word is a plural noun?",["Book","Books","Reading","Read"],1,"Books refers to more than one book.")
];
export function scoredQuestion(seed){
 const q=scoredBank[seed.readUInt32BE(0)%scoredBank.length];
 const options=q.options.slice();
 for(let i=options.length-1;i>0;i--){const j=seed[4+i]%(i+1);[options[i],options[j]]=[options[j],options[i]]}
 return {...q,options};
}
export function publicQuestion(q){const {correctAnswer,explanation,...visible}=q;return visible}
export function answerText(q){return q.options.find(o=>o.id===q.correctAnswer).text}
