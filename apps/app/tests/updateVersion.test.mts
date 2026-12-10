import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newerRelease} from '../src/updateVersion.ts';
test('only report a newer well-formed deployed version',()=>{
 const commit='a'.repeat(40);
 assert.equal(newerRelease('0.0.99',{version:'0.0.100',commit}),'0.0.100');
 assert.equal(newerRelease('0.0.100',{version:'0.0.100',commit}),null);
 assert.equal(newerRelease('0.0.100',{version:'0.0.99',commit}),null);
 for(const bad of [null,{}, {version:'0.0.101',commit:'bad'}, {version:'0.0.9999999999999999999',commit}, {version:'0.0.01',commit}, {version:'<script>',commit}])assert.equal(newerRelease('0.0.100',bad),null);
 assert.equal(newerRelease('Build unknown',{version:'0.0.100',commit}),null);
});
