import test from 'node:test';
import assert from 'node:assert/strict';
import {derivePrivateIdentity} from '../src/private-identity.mjs';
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
