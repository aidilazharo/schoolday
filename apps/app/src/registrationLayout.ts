// Display only; preserve institution IDs.
export const SUPPORT_COOLDOWN_MS=86400000;
export function supportAvailable(last:number,now:number){return Number.isFinite(now)&&now>=0&&(!Number.isFinite(last)||last<=0||now-last>=SUPPORT_COOLDOWN_MS)}
export function registrationInstitutionName(name:string){
 const rules: [string,string][]=[["SJK\\s*\\(C\\)","Sekolah Jenis Kebangsaan (Cina)"],["SJK\\s*\\(T\\)","Sekolah Jenis Kebangsaan (Tamil)"],["SJKC","Sekolah Jenis Kebangsaan (Cina)"],["SJKT","Sekolah Jenis Kebangsaan (Tamil)"],["SMK","Sekolah Menengah Kebangsaan"],["SK","Sekolah Kebangsaan"],["MRSM","Maktab Rendah Sains MARA"],["SBPI","Sekolah Berasrama Penuh Integrasi"]];
 let value=name.trim();
 for(const [prefix,full] of rules)value=value.replace(new RegExp('^'+prefix+'(?=\\s|$)','i'),full);
 if(/^(universiti|university)\b/i.test(value))value=value.replace(/\s+\([A-Za-z0-9 /-]{2,18}\)\s*$/,'');
 return value;
}
