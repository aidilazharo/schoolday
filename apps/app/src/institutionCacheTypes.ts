export const INSTITUTION_REFRESH_MS=24*60*60*1000;
export type PublicInstitution={id:string;name:string;kind:string;level:string;featured:boolean;state?:string;code?:string;canonicalName?:string};
export type InstitutionPack={schemaVersion:1;country:'MY';version:string;coverage:string;institutions:PublicInstitution[]};
export type Cached={pack:InstitutionPack;checkedAt:number;commitId?:string};
export type CatalogueRevision={version:string;checkedAt:number;commitId?:string};
export type CatalogueCommit={value:Cached;committed:boolean};
export function catalogueRevision(value:Cached|null):CatalogueRevision|null{
 return value?{version:value.pack.version,checkedAt:value.checkedAt,commitId:value.commitId}:null;
}
// A public display catalogue is not an account-data cache. Project only the
// documented fields, without traversing arbitrary extra (even cyclic) data.
export function projectInstitutionPack(v:unknown):InstitutionPack|null{
 if(!v||typeof v!=='object')return null;
 const p=v as InstitutionPack;
 if(p.schemaVersion!==1||p.country!=='MY'||typeof p.version!=='string'||!/^[a-f0-9]{16}$/.test(p.version)||!['featured-only','bundled-snapshot','imported-snapshot'].includes(p.coverage)||!Array.isArray(p.institutions)||!p.institutions.length||p.institutions.length>31000)return null;
 const seen=new Set<string>(),institutions:PublicInstitution[]=[];
 for(const r of p.institutions){
  if(!r||typeof r.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(r.id)||seen.has(r.id)||typeof r.name!=='string'||!r.name.trim()||r.name.length>160||!['school','university','college','kindergarten'].includes(r.kind)||!['primary','secondary','higher','preschool','other'].includes(r.level)||typeof r.featured!=='boolean'||[r.state,r.code,r.canonicalName].some(x=>x!==undefined&&(typeof x!=='string'||x.length>160)))return null;
  seen.add(r.id);
  institutions.push({id:r.id,name:r.name,kind:r.kind,level:r.level,featured:r.featured,
   ...(r.state===undefined?{}:{state:r.state}),...(r.code===undefined?{}:{code:r.code}),...(r.canonicalName===undefined?{}:{canonicalName:r.canonicalName})});
 }
 return {schemaVersion:1,country:'MY',version:p.version,coverage:p.coverage,institutions};
}
export function validInstitutionPack(v:unknown):v is InstitutionPack{return projectInstitutionPack(v)!==null}
