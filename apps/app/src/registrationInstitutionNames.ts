import type {PublicInstitution} from './institutionCacheTypes';

const prefixes = [
 [/^SEKOLAH\s+JENIS\s+KEBANGSAAN\s*\(\s*(?:TAMIL|T)\s*\)(?=\s|$)/i,'SJK(T)'],
 [/^SEKOLAH\s+JENIS\s+KEBANGSAAN\s*\(\s*(?:CINA|C)\s*\)(?=\s|$)/i,'SJK(C)'],
 [/^SEKOLAH\s+MENENGAH\s+KEBANGSAAN(?=\s|$)/i,'SMK'],
 [/^SEKOLAH\s+MENENGAH\s+AGAMA(?=\s|$)/i,'SMA'],
 [/^SEKOLAH\s+BERASRAMA\s+PENUH\s+INTEGRASI(?=\s|$)/i,'SBPI'],
 [/^SEKOLAH\s+KEBANGSAAN(?=\s|$)/i,'SK'],
 [/^SEKOLAH\s+MENENGAH\s+SAINS(?=\s|$)/i,'SMS'],
 [/^SEKOLAH\s+AGAMA(?=\s|$)/i,'SA'],
 [/^SEKOLAH\s+MENENGAH\s+RENDAH\s+AGAMA(?=\s|$)/i,'SMRA'],
 [/^SEKOLAH\s+RENDAH\s+AGAMA\s+BERSEPADU(?=\s|$)/i,'SRAB'],
 [/^SEKOLAH\s+RENDAH\s+AGAMA(?=\s|$)/i,'SRA'],
 [/^KOLEJ\s+VOKASIONAL(?=\s|$)/i,'KV'],
 [/^MAKTAB\s+RENDAH\s+SAINS\s+MARA(?=\s|$)/i,'MRSM'],
] as const;
export function registrationInstitutionName(name:string):string {
 const trimmed=name.trim();
 if(/^UNIVERSITI\s+ISLAM\s+ANTARABANGSA\s+MALAYSIA\s*\(\s*UIA\s*\/\s*UIAM\s*\)$/i.test(trimmed))return 'UNIVERSITI ISLAM ANTARABANGSA MALAYSIA';
 for(const [pattern,short] of prefixes)if(pattern.test(trimmed))return trimmed.replace(pattern,short).replace(/\s+/g,' ');
 return trimmed;
}
export function matchesRegistrationInstitution(item:Pick<PublicInstitution,'id'|'name'|'canonicalName'>,search:string):boolean {
 const query=search.trim().replace(/\s+/g,' ').toLowerCase();
 if(!query)return true;
 const display=registrationInstitutionName(item.name);
 return [item.name,item.canonicalName??'',display,display.replace(/\(([ct])\)/gi,'$1'),item.id==='my-uia'?'UIA UIAM IIUM':''].some(text=>text.replace(/\s+/g,' ').toLowerCase().includes(query));
}


// Preserve the current selection without lifting the result cap or
// reordering the catalogue's first results when the selection fits.
export function registrationInstitutionOptions<T extends Pick<PublicInstitution,'id'|'name'|'canonicalName'>>(
 items:readonly T[],query:string,selectedId:string,
):T[]{
 const limit=100;
 const options=items.filter(item=>item.id===selectedId||matchesRegistrationInstitution(item,query)).slice(0,limit);
 if(!selectedId||options.some(item=>item.id===selectedId))return options;
 const selected=items.find(item=>item.id===selectedId);
 return selected?[...options.slice(0,limit-1),selected]:options;
}

// Keep live IDs out of the demo channel/legacy asset-key namespace.
export function institutionLogoChannel(id:string):string {
 switch(id){
  case 'my-sk-cyberjaya': return 'school';
  case 'my-smk-cyberjaya': return 'secondary';
  case 'my-um': return 'university';
  default: return id.startsWith('my-')?id:'';
 }
}
