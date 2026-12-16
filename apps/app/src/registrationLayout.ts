// Display only; preserve institution IDs.
export const SUPPORT_COOLDOWN_MS=86400000;
export function supportAvailable(last:number,now:number){return Number.isFinite(now)&&now>=0&&(!Number.isFinite(last)||last<=0||now-last>=SUPPORT_COOLDOWN_MS)}
export function registrationInstitutionName(name:string){
 const rules: [string,string][]=[["(?:SEKOLAH\\s+JENIS\\s+KEBANGSAAN\\s*\\(\\s*(?:CINA|C)\\s*\\)|SJK\\s*\\(C\\)|SJKC)","SJK(C)"],["(?:SEKOLAH\\s+JENIS\\s+KEBANGSAAN\\s*\\(\\s*(?:TAMIL|T)\\s*\\)|SJK\\s*\\(T\\)|SJKT)","SJK(T)"],["(?:SEKOLAH\\s+MENENGAH\\s+KEBANGSAAN|SMK)","SMK"],["(?:SEKOLAH\\s+MENENG?GAH\\s+AGAMA|SMA)","SMA"],["(?:SEKOLAH\\s+BERASRAMA\\s+PENUH\\s+INTEGRASI|SBPI)","SBPI"],["(?:MAKTAB\\s+RENDAH\\s+SAINS\\s+MARA|MRSM)","MRSM"],["(?:SEKOLAH\\s+KEBANGSAAN|SK)","SK"]];
 let value=name.trim();
 for(const [prefix,full] of rules)value=value.replace(new RegExp('^'+prefix+'(?=\\s|$)','i'),full);
 if(/^(universiti|university)\b/i.test(value))value=value.replace(/\s+\([A-Za-z0-9 /-]{2,18}\)\s*$/,'');
 return value;
}
