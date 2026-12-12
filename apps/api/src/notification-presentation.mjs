import {normalizeInstitutionName} from './institution-names.mjs';
const known=Object.freeze({'my-sk-cyberjaya':'sk','my-smk-cyberjaya':'smk','my-um':'um'});
const knownNames=Object.freeze({'my-sk-cyberjaya':'SK Cyberjaya','my-smk-cyberjaya':'SMK Cyberjaya','my-um':'Universiti Malaya'});
export function notificationPresentation(row){
 const generic={title:'Schoolday',body:'You have a new notification.',logoKey:'schoolday'};
 if(row.kind!=='group'||row.show_institution!==true||typeof row.institution_name!=='string'||typeof row.institution_id!=='string')return generic;
 const clean=normalizeInstitutionName(row.institution_name,row.institution_kind).replace(/[\p{Cc}\p{Cf}]/gu,' ').replace(/\s+/g,' ').trim().slice(0,120);
 if(!clean)return generic;
 // Future subgroup delivery must supply server-derived metadata only after
 // verifying active membership in the specific subgroup/session. A parent
 // institution membership alone is not enough. Never use message text as title.
 const subgroup=row.subgroup_authorized===true&&typeof row.subgroup_name==='string'
  ?row.subgroup_name.replace(/[\p{Cc}\p{Cf}]/gu,' ').replace(/\s+/g,' ').trim().slice(0,120):'';
 const institution=Object.hasOwn(knownNames,row.institution_id)?knownNames[row.institution_id]:clean;
 return {...generic,title:subgroup||institution,logoKey:Object.hasOwn(known,row.institution_id)?known[row.institution_id]:'schoolday'};
}
