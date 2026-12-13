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

/** Local structural check, not official identity verification. Use Malaysia calendar date. */
export function registrationIdentity(nric,birthYear,instant=new Date()){
 const now=new Date(instant.getTime()+8*3600000);
 if(typeof nric!=='string'||!/^\d{12}$/.test(nric))return null;
 if(birthYear!==undefined)return derivePrivateIdentity(nric,birthYear,now);
 // Legacy clients supplied an explicit adult attestation but no century.
 const yy=Number(nric.slice(0,2));
 return [1900+yy,2000+yy].map(year=>derivePrivateIdentity(nric,year,now)).find(x=>x&&x.age>=18)??null;
}
