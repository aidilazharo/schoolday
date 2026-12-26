import test from 'node:test';
import assert from 'node:assert/strict';
import {gameChoicesFor,initialGameFor,legacyCreationAllowed} from '../src/gameCutoverPolicy.ts';
test('cutover replaces Tic-Tac-Toe and retains Chess even if World rendering is disabled',()=>{
 assert.deepEqual(gameChoicesFor(true,true),['world','chess']);
 assert.equal(initialGameFor(true,true),'world');
 assert.deepEqual(gameChoicesFor(false,true),['chess']);
 assert.equal(initialGameFor(false,true),'chess');
 assert.deepEqual(gameChoicesFor(true,false),['world','chess','tic']);
 assert.equal(initialGameFor(true,false),'tic');
});
test('no new legacy games when server or client cutover activates, invalid capability fails closed',()=>{
 assert.equal(legacyCreationAllowed(false,undefined),true);
 assert.equal(legacyCreationAllowed(false,true),true);
 for(const value of [false,null,'true',0,{}])assert.equal(legacyCreationAllowed(false,value),false);
 for(const value of [undefined,true,false])assert.equal(legacyCreationAllowed(true,value),false);
});
