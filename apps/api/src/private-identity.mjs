// Private owner-only preview, never persisted or included in public profile.
const regions={
 Johor:'01 21 22 23 24',Kedah:'02 25 26 27',Kelantan:'03 28 29',Melaka:'04 30','Negeri Sembilan':'05 31 59',Pahang:'06 32 33','Pulau Pinang':'07 34 35',Perak:'08 36 37 38 39',Perlis:'09 40',Selangor:'10 41 42 43 44',Terengganu:'11 45 46',Sabah:'12 47 48 49',Sarawak:'13 50 51 52 53','Kuala Lumpur':'14 54 55 56 57',Labuan:'15 58',Putrajaya:'16'
};
const states=new Map(Object.entries(regions).flatMap(([name,codes])=>codes.split(' ').map(code=>[code,name])));
export function derivePrivateIdentity(nric,birthYear,now=new Date()){
 if(typeof nric!=='string'||!/^\d{12}$/.test(nric)||!Number.isInteger(birthYear)||birthYear<1900||birthYear>now.getUTCFullYear()||birthYear%100!==Number(nric.slice(0,2)))return null;
 const month=Number(nric.slice(2,4)),day=Number(nric.slice(4,6)),date=new Date(Date.UTC(birthYear,month-1,day));
 if(date.getUTCFullYear()!==birthYear||date.getUTCMonth()!==month-1||date.getUTCDate()!==day||date>now)return null;
 const age=now.getUTCFullYear()-birthYear-(now.getUTCMonth()<month-1||now.getUTCMonth()===month-1&&now.getUTCDate()<day?1:0);
 if(age>125)return null;
 return {age,birthState:states.get(nric.slice(6,8))||'Unknown or outside Malaysia',recordedSex:Number(nric[11])%2?'Male':'Female'};
}

// JPN Kod Negeri and Kod Negara public reference tables, checked 2026-12-13.
// Unknown-state (82), stateless (98) and unspecified (99) are listed, not automatically invalid.
const registrationBirthplaceCodes=new Set('01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 16 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 71 72 74 75 76 77 78 79 82 83 84 85 86 87 88 89 90 91 92 93 98 99'.split(' '));
export function validRegistrationBirthplace(nric){
 return typeof nric==='string'&&/^[0-9]{12}$/.test(nric)&&registrationBirthplaceCodes.has(nric.slice(6,8));
}
/** Local structural check, not official identity verification. Use Malaysia calendar date. */
export function registrationIdentity(nric,birthYear,instant=new Date()){
 const now=new Date(instant.getTime()+8*3600000);
 if(!validRegistrationBirthplace(nric))return null;
 if(birthYear!==undefined)return derivePrivateIdentity(nric,birthYear,now);
 // Older clients cannot resolve the century. Never infer an adult age if a plausible minor birth date also exists.
 const yy=Number(nric.slice(0,2));
 const candidates=[1900+yy,2000+yy].map(year=>derivePrivateIdentity(nric,year,now)).filter(Boolean);
 return candidates.length&&candidates.every(x=>x.age>=18)?candidates[candidates.length-1]:null;
}
