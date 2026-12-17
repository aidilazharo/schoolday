import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chatRenderLimit,chatRenderWindow} from '../src/chatRenderWindow.ts';

test('renders only the latest bounded batch from a full buffered conversation',()=>{
 const rows=Array.from({length:500},(_,i)=>({id:String(i)}));
 const page=chatRenderWindow(rows,null);
 assert.equal(page.rows.length,chatRenderLimit);
 assert.equal(page.rows[0].id,'450');
 assert.equal(page.rows.at(-1)?.id,'499');
 assert.equal(page.hasNewer,false);
 const older=chatRenderWindow(rows,page.olderBeforeId);
 assert.equal(older.rows.at(-1)?.id,'449');
 assert.equal(older.hasNewer,true);
 assert.equal(older.newerBeforeId,null);
});

test('older batch stays anchored as new messages arrive; removed anchor recovers',()=>{
 const rows=Array.from({length:130},(_,i)=>({id:String(i)}));
 const older=chatRenderWindow(rows,'80');
 assert.deepEqual(chatRenderWindow([...rows,{id:'130'}],'80').rows,older.rows);
 assert.equal(chatRenderWindow(rows.filter(r=>r.id!=='80'),'80').rows.at(-1)?.id,'129');
 assert.deepEqual(chatRenderWindow([],null).rows,[]);
});
