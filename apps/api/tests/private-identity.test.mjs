import test from 'node:test';
import assert from 'node:assert/strict';
import {derivePrivateIdentity,registrationIdentity,validRegistrationBirthplace} from '../src/private-identity.mjs';
test('private identity preview requires confirmed century, valid date and known state codes',()=>{
 const now=new Date('2026-12-12T00:00:00Z');
 // Synthetic fixture identifiers only.
 assert.deepEqual(derivePrivateIdentity('001213100001',2000,now),{age:25,birthState:'Selangor',recordedSex:'Male'});
 assert.equal(derivePrivateIdentity('000229410002',2000,now).recordedSex,'Female');
 assert.equal(derivePrivateIdentity('000229410002',1900,now),null);
 assert.equal(derivePrivateIdentity('001213100001',1999,now),null);
 assert.equal(derivePrivateIdentity('001332100001',2000,now),null);
 assert.equal(derivePrivateIdentity('001213820001',2000,now).birthState,'Unknown or outside Malaysia');
});

test('registration rejects impossible dates and mismatched centuries without treating the NRIC as verified identity',()=>{
 const now=new Date('2026-12-12T16:00:00Z');
 assert.equal(registrationIdentity('900230010099',1990,now),null);
 assert.equal(registrationIdentity('900101010099',1991,now),null);
 assert.equal(registrationIdentity('000229410002',1900,now),null);
 assert.equal(registrationIdentity('000229410002',2000,now).age,26);
 assert.equal(registrationIdentity('100101010099',2010,now).age,16);
 assert.equal(registrationIdentity('900101010099',undefined,now).age,36);
 assert.equal(registrationIdentity('900230010099',undefined,now),null);
 assert.equal(registrationIdentity('081213010099',2008,now).age,18);
});

test('registration accepts JPN domestic, overseas and unknown codes and rejects unlisted codes',()=>{
 const now=new Date('2026-12-13T00:00:00Z');
 for(const code of ['01','16','21','59','60','68','71','72','74','79','82','83','93','98','99']){
  const n='900101'+code+'0099';assert.equal(validRegistrationBirthplace(n),true);assert.ok(registrationIdentity(n,1990,now));
 }
 for(const code of ['00','17','20','69','70','73','80','81','94','95','96','97']){
  const n='900101'+code+'0099';assert.equal(validRegistrationBirthplace(n),false);assert.equal(registrationIdentity(n,1990,now),null);
 }
 assert.equal(validRegistrationBirthplace('90010101009'),false);
 assert.equal(registrationIdentity('100101010099',undefined,now),null);
 assert.equal(registrationIdentity('100101010099',1910,now).age,116);
 assert.equal(registrationIdentity('100101010099',2010,now).age,16);
});

 test('automatic adult purchase eligibility rejects a plausible minor century',()=>{
 const now=new Date('2026-12-14T00:00:00Z');
 assert.ok(registrationIdentity('790101060001',undefined,now));
 assert.ok(registrationIdentity('080101060001',undefined,now));
 assert.equal(registrationIdentity('100101060001',undefined,now),null);
 assert.equal(registrationIdentity('080101000001',undefined,now),null);
 });
