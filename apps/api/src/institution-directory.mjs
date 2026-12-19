import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {normalizeInstitutionName} from './institution-names.mjs';
// Public discovery only: directory entries never confer institutional membership.
export const featuredInstitutions=[
  {
    "id": "my-smk-cyberjaya",
    "name": "SMK Cyberjaya",
    "kind": "school",
    "level": "secondary",
    "country": "MY",
    "featured": true,
    "source": "requested-default",
    "verification": "pending"
  },
  {
    "id": "my-sk-cyberjaya",
    "name": "SK Cyberjaya",
    "kind": "school",
    "level": "primary",
    "country": "MY",
    "featured": true,
    "source": "requested-default",
    "verification": "pending"
  },
  {
    "id": "my-sk-jerantut",
    "name": "SK Jerantut",
    "kind": "school",
    "level": "primary",
    "country": "MY",
    "featured": true,
    "source": "requested-default",
    "verification": "pending"
  },
  {
    "id": "my-um",
    "name": "Universiti Malaya",
    "kind": "university",
    "level": "higher",
    "country": "MY",
    "featured": true,
    "source": "requested-default",
    "verification": "pending"
  },
  {
    "id": "my-unikl",
    "name": "Universiti Kuala Lumpur (UniKL)",
    "kind": "university",
    "level": "higher",
    "country": "MY",
    "featured": true,
    "source": "requested-default",
    "verification": "pending"
  },
  {
    "id": "my-uia",
    "name": "Universiti Islam Antarabangsa Malaysia (UIA / UIAM)",
    "kind": "university",
    "level": "higher",
    "country": "MY",
    "featured": true,
    "source": "requested-default",
    "verification": "pending"
  },
  {
    "id": "my-perdana",
    "name": "Perdana University",
    "kind": "university",
    "level": "higher",
    "country": "MY",
    "featured": true,
    "source": "requested-default",
    "verification": "pending"
  },
  {
    "id": "my-upm",
    "name": "Universiti Putra Malaysia (UPM)",
    "kind": "university",
    "level": "higher",
    "country": "MY",
    "featured": true,
    "source": "requested-default",
    "verification": "pending"
  }
];
export const sources=[
 {name:'KPM June 2022 school snapshot (MySchoolList mirror)',url:'https://github.com/apitlekays/MySchoolList/tree/967adfcd992af8c2660d2009514de00f3929e346'},
 {name:'KPM / MyGDX school directory',url:'https://www.mygdx.gov.my/en/landing-page/catalog-user/3e061c66-9c0c-480e-85ff-823a05bfeb91'},
 {name:'JPT public universities',url:'https://jpt.mohe.gov.my/index.php/en/hei/public-hei/public-universities'},
 {name:'MQA private universities',url:'https://www.mqa.gov.my/mqr/english/eakrbyipts.cfm'},
 {name:'MARA institution directory',url:'https://www.mara.gov.my/institusi-pendidikan-mara-lp/'},
 {name:'MRSM Dungun opening (58th MRSM)',url:'https://www.mara.gov.my/%F0%9D%97%A0%F0%9D%97%A5%F0%9D%97%A6%F0%9D%97%A0-%F0%9D%97%97%F0%9D%97%A8%F0%9D%97%A1%F0%9D%97%9A%F0%9D%97%A8%F0%9D%97%A1-%F0%9D%97%A0%F0%9D%97%98%F0%9D%97%A0%F0%9D%97%94%F0%9D%97%A1%F0%9D%97%A7%F0%9D%97%94%F0%9D%97%A3%F0%9D%97%9E%F0%9D%97%94%F0%9D%97%A1-%F0%9D%97%94%F0%9D%97%9A%F0%9D%97%98%F0%9D%97%A1%F0%9D%97%97%F0%9D%97%94-%F0%9D%97%9E%F0%9D%97%98%F0%9D%97%96%F0%9D%97%98%F0%9D%97%A0%F0%9D%97%98%F0%9D%97%A5%F0%9D%97%9F%F0%9D%97%94%F0%9D%97%A1%F0%9D%97%9A%F0%9D%97%94%F0%9D%97%A1-%F0%9D%97%A3%F0%9D%97%98%F0%9D%97%A1%F0%9D%97%97%F0%9D%97%9C%F0%9D%97%97%F0%9D%97%9C%F0%9D%97%9E%F0%9D%97%94%F0%9D%97%A1-%F0%9D%97%A0%F0%9D%97%94%F0%9D%97%A5%F0%9D%97%94-2-1-4/'}
];
const validId=/^[a-zA-Z0-9_-]{1,100}$/;
function validSnapshotDate(value){
 if(typeof value!=='string'||value.length!==10||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const date=new Date(value+'T00:00:00Z');
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
const uiamDisplayName='UNIVERSITI ISLAM ANTARABANGSA MALAYSIA';
const importedUiamName=/^universiti\s+islam\s+antarabangsa\s+malaysia(?:\s*\(\s*(?:uia\s*\/\s*uiam|uia|uiam|iium)\s*\))?$/i;
const normalizedKey=value=>typeof value==='string'?value.trim().toUpperCase().replace(/\s+/g,' '):'';
function matchesFeaturedSchool(row,featured,reference){
 if(!reference||row.kind!=='school'||row.level!==featured.level)return false;
 const [,name,code,,state]=reference;
 if(normalizedKey(normalizeInstitutionName(row.name,'school'))!==normalizedKey(normalizeInstitutionName(name,'school')))return false;
 const rowCode=normalizedKey(row.code),rowState=normalizedKey(row.state);
 // A school name alone is not enough to replace a featured record.
 // A conflicting code or state keeps both entries distinct.
 return Boolean((rowCode||rowState)&&(!rowCode||rowCode===normalizedKey(code))&&(!rowState||rowState===normalizedKey(state)));
}
export function loadDirectory(path=process.env.SCHOOLDAY_INSTITUTION_DIRECTORY_PATH){
 const merged=new Map(featuredInstitutions.map(x=>[x.id,x]));
 let coverage='featured-only',asOf=null;
 if(path===undefined){
   const bundled=JSON.parse(readFileSync(new URL('./malaysia-institutions.json',import.meta.url),'utf8'));
   for(const [id,name,code,level,state] of bundled.schools){merged.set(id,{id,name,code,level,state,kind:'school',country:'MY',featured:merged.has(id),source:'KPM',verification:'historical-source'});}
   for(const [id,name,kind,source] of bundled.universities){merged.set(id,{id,name,kind,level:'higher',country:'MY',featured:merged.has(id),source,verification:'source-listed'});}
   coverage='bundled-snapshot';asOf=bundled.schoolAsOf+'-01';
 }
 if(path){
   const raw=readFileSync(path);if(raw.length>20_000_000)throw Error('Institution directory exceeds size limit');
   const data=JSON.parse(raw);
   if(data?.schemaVersion!==1||!Array.isArray(data.institutions)||!data.institutions.length||data.institutions.length>30000||!validSnapshotDate(data.asOf))throw Error('Invalid directory snapshot');
   const seen=new Set();
   const schoolIds=new Set(featuredInstitutions.filter(item=>item.kind==='school').map(item=>item.id));
   const {schools}=JSON.parse(readFileSync(new URL('./malaysia-institutions.json',import.meta.url),'utf8'));
   const featuredSchoolReferences=new Map(schools.filter(([id])=>schoolIds.has(id)).map(row=>[row[0],row]));
   for(const row of data.institutions){
     if(!row||typeof row.id!=='string'||!validId.test(row.id)||seen.has(row.id)||typeof row.name!=='string'||!row.name.trim()||row.name.length>160||!['school','university','college','kindergarten'].includes(row.kind)||!['primary','secondary','higher','preschool','other'].includes(row.level)||row.country!=='MY'||!['KPM','JPT','MQA'].includes(row.source))throw Error('Invalid institution record');
     seen.add(row.id);
     const key=normalizedKey(row.name);
     // Match only the exact parent university, not a campus or a school
     // with a similar name. Suppress the synthetic fallback, not an imported ID.
     const uiam=row.kind==='university'&&importedUiamName.test(row.name.trim());
     const featured=featuredInstitutions.find(d=>d.id===row.id)||featuredInstitutions.find(d=>{
      if(d.kind==='school')return matchesFeaturedSchool(row,d,featuredSchoolReferences.get(d.id));
      if(d.id==='my-uia')return uiam;
      return d.kind===row.kind&&normalizedKey(d.name)===key;
     });
     if(featured&&!seen.has(featured.id))merged.delete(featured.id);
     const clean={id:row.id,name:uiam?uiamDisplayName:row.name.trim(),kind:row.kind,level:row.level,country:'MY',featured:Boolean(featured),source:row.source,verification:'source-listed'};
     if(uiam)clean.canonicalName=uiamDisplayName+' (UIA / UIAM / IIUM)';
     if(typeof row.state==='string'&&row.state.length<=80)clean.state=row.state;
     if(typeof row.code==='string'&&row.code.length<=40)clean.code=row.code;
     merged.set(row.id,clean);
   }
   coverage='imported-snapshot';asOf=data.asOf;
 }
 if(coverage!=='featured-only'){
   const mrsm=JSON.parse(readFileSync(new URL('./malaysia-mrsm.json',import.meta.url),'utf8'));
   const fold=value=>value?.trim().replace(/\s+/g,' ').toUpperCase()??'';
   const keyOf=(name,state)=>JSON.stringify([fold(normalizeInstitutionName(name,'school')),fold(state)]);
   const knownNames=new Set([...merged.values()].filter(x=>x.kind==='school').map(x=>keyOf(x.name,x.state)));
   for(const [id,name,state] of mrsm.schools){
     const key=keyOf(name,state);
     if(merged.has(id)||knownNames.has(key))continue;
     merged.set(id,{id,name,state,kind:'school',level:'secondary',country:'MY',featured:false,source:'MARA',verification:'source-listed'});
     knownNames.add(key);
   }
 }
 const institutions=[...merged.values()].map(item=>{const name=normalizeInstitutionName(item.name,item.kind);const canonicalName=name!==item.name?item.name:item.kind==='school'&&/^MRSM\s+/i.test(name)?name.replace(/^MRSM\s+/i,'MAKTAB RENDAH SAINS MARA '):undefined;return {...item,name,...(canonicalName?{canonicalName}:{})};}).sort((a,b)=>Number(b.featured)-Number(a.featured)||a.name.localeCompare(b.name,'en-MY')||a.id.localeCompare(b.id));
 const version=createHash('sha256').update(JSON.stringify({institutions,asOf,coverage})).digest('hex').slice(0,16);
 return {schemaVersion:1,country:'MY',version,coverage,asOf,sources,institutions};
}
