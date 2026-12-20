export const INSTITUTION_REFRESH_MS=24*60*60*1000;
export type PublicInstitution={id:string;name:string;kind:string;level:string;featured:boolean;state?:string;code?:string;canonicalName?:string};
export type InstitutionPack={schemaVersion:1;country:'MY';version:string;coverage:string;institutions:PublicInstitution[]};
export type Cached={pack:InstitutionPack;checkedAt:number;commitId?:string};
export type CatalogueRevision={version:string;checkedAt:number;commitId?:string};
export type CatalogueCommit={value:Cached;committed:boolean};
export function catalogueRevision(value:Cached|null):CatalogueRevision|null{
 return value?{version:value.pack.version,checkedAt:value.checkedAt,commitId:value.commitId}:null;
}
export function validInstitutionPack(v:unknown):v is InstitutionPack{
 if(!v||typeof v!=='object')return false;
 const p=v as InstitutionPack;
 if(p.schemaVersion!==1||p.country!=='MY'||typeof p.version!=='string'||!/^[a-f0-9]{16}$/.test(p.version)||!['featured-only','bundled-snapshot','imported-snapshot'].includes(p.coverage)||!Array.isArray(p.institutions)||!p.institutions.length||p.institutions.length>31000)return false;
 const seen=new Set<string>();
 for(const r of p.institutions){
  if(!r||typeof r.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(r.id)||seen.has(r.id)||typeof r.name!=='string'||!r.name.trim()||r.name.length>160||!['school','university','college','kindergarten'].includes(r.kind)||!['primary','secondary','higher','preschool','other'].includes(r.level)||typeof r.featured!=='boolean'||[r.state,r.code,r.canonicalName].some(x=>x!==undefined&&typeof x!=='string'))return false;
  seen.add(r.id);
 }
 return true;
}
