// Diagnostics are a user-approved classification, not collected telemetry or free text.
export const diagnosticSubject='Consented technical diagnostic';
const platforms={web:'Web',android:'Android',ios:'iOS'};
const areas={startup:'Startup',sign_in:'Sign-in',navigation:'Navigation',notifications:'Notifications',other:'Other'};
const symptoms={not_loading:'Does not load',slow:'Slow or unresponsive',unexpected:'Unexpected behaviour',unavailable:'Unavailable'};
const keys=['consent','platform','area','symptom'];
const allowed=(map,key)=>typeof key==='string'&&Object.hasOwn(map,key);
export function supportDiagnostic(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||
   !keys.every(key=>Object.hasOwn(value,key))||value.consent!==true||!allowed(platforms,value.platform)||!allowed(areas,value.area)||!allowed(symptoms,value.symptom))return null;
 return {category:'technical',subject:diagnosticSubject,
  details:'Platform: '+platforms[value.platform]+'; Area: '+areas[value.area]+'; Symptom: '+symptoms[value.symptom]+'.'};
}
