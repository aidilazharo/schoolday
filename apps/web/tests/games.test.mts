import test from 'node:test';
import assert from 'node:assert/strict';
import {Chess} from 'chess.js';
import {initial,localMove} from '../src/gameModel.ts';
import {destinations} from '../src/moduleCatalog.ts';
test('Games is a Connect destination, excluded from kindergarten',()=>{assert.ok(destinations('Connect','Student',false,'undergraduate',21).some(m=>m.id==='Games'));assert.ok(!destinations('Connect','Student',true,'kindergarten',5).some(m=>m.id==='Games'))});
test('local tic win',()=>{const c=new Chess();let s=initial('tic');for(const index of [0,3,1,4,2])s=localMove(s,{type:'move',index},c);assert.equal(s.winner,'X');assert.equal(localMove(s,{type:'move',index:8},c),s)});
test('local chess legality and mate',()=>{const c=new Chess();let s=initial('chess');assert.equal(localMove(s,{type:'move',from:'e2',to:'e5'},c),s);for(const [from,to] of [['f2','f3'],['e7','e5'],['g2','g4'],['d8','h4']])s=localMove(s,{type:'move',from,to},c);assert.equal(s.winner,'Black')});
