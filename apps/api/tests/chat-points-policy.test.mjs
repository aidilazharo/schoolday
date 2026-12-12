import test from 'node:test';
import assert from 'node:assert/strict';
import {chatPointsQuote} from '../src/chat-points-policy.mjs';
test('only sending images and videos is marked chargeable; rates and settlement remain disabled',()=>{
 for(const action of ['image','video'])assert.deepEqual(chatPointsQuote(action),{action,chargeable:true,points:null,policyVersion:1,settlementEnabled:false});
 for(const action of ['text','document','voice','contact','location','quiz','event','poll','sticker','voice_call','video_call'])assert.deepEqual(chatPointsQuote(action),{action,chargeable:false,points:0,policyVersion:1,settlementEnabled:false});
 for(const action of ['unknown','constructor','__proto__',null])assert.throws(()=>chatPointsQuote(action),/Unknown chat action/);
});
