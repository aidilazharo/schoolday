import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createChatTextSearch} from '../src/chatTextSearch.ts';

test('local text search supports multilingual text, literal punctuation, and combined terms',()=>{
 const rows=[{id:1,text:'Jejak ＫＬ [2026] 中文'}, {id:2,text:'Bahasa 中文'}, {id:3,text:'kelas Tamil தமிழ்'}];
 const search=createChatTextSearch(rows);
 assert.deepEqual(search(' [2026]   kl ').map(row=>row.id),[1]);
 assert.deepEqual(search('中文').map(row=>row.id),[1,2]);
 assert.deepEqual(search('தமிழ்').map(row=>row.id),[3]);
 assert.deepEqual(search('.*'),[]);
 assert.equal(search('  '),rows);
});

test('a new conversation or a revoked view cannot reuse the previous search index',()=>{
 const first=createChatTextSearch([{text:'fixture phrase from old conversation'}]);
 const second=createChatTextSearch([{text:'other conversation'}]);
 const revoked=createChatTextSearch([]);
 assert.equal(first('fixture phrase').length,1);
 assert.equal(second('fixture phrase').length,0);
 assert.equal(revoked('fixture phrase').length,0);
});
