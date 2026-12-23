import assert from 'node:assert/strict';
import {test} from 'node:test';
import {isEncryptedEnvelope} from '../src/encryptedEnvelope.ts';
test('encrypted envelopes use canonical even-length lower-case ASCII hex',()=>{
 for(const value of ['ab'.repeat(29),'ab'.repeat(4124),'0123456789abcdef'.repeat(4)])assert.equal(isEncryptedEnvelope(value),true);
 for(const value of ['ab'.repeat(28),'a'.repeat(59),'ab'.repeat(4125),'AB'.repeat(29),'private'.repeat(10),'a'.repeat(59)+'\n','a'.repeat(58)+'\r\n','é'.repeat(30),'０'.repeat(58),null,undefined,123,{}])assert.equal(isEncryptedEnvelope(value),false);
});
