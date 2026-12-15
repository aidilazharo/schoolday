import {test} from 'node:test';
import assert from 'node:assert/strict';
import {friendState,acceptedFriend,verifiedFriendEmails} from '../src/room-friends.mjs';
test('friend state only permits recipient acceptance of a live pending request',()=>{
 const row={status:'pending',requester_id:'a',created:100};
 assert.equal(friendState(null,'a',100),'none');
 assert.equal(friendState(row,'a',100),'outgoing');
 assert.equal(friendState(row,'b',100),'incoming');
 assert.equal(friendState(row,'b',100+30*86400000),'unavailable');
 assert.equal(friendState({...row,status:'accepted'},'b',100),'accepted');
 for(const status of ['declined','revoked','blocked'])assert.equal(friendState({...row,status},'b',100),'unavailable');
});
test('accepted friendship requires a real matching row and locks against revocation',async()=>{
 let checked=false;
 const one=async(db,sql,args)=>{checked=true;assert.match(sql,/status='accepted'/);assert.match(sql,/FOR SHARE/);assert.deepEqual(args,['a','b']);return {id:'contact'}};
 assert.equal(await acceptedFriend({},one,'a','b'),true);assert.equal(checked,true);
 assert.equal(await acceptedFriend({},async()=>undefined,'a','b'),false);
 assert.equal(await acceptedFriend({},()=>{throw Error('unexpected query')},'a',null),false);
});
test('existing independently verified adult policy is not widened by friend requests',()=>{
 assert.deepEqual([...verifiedFriendEmails({SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS:' A@EXAMPLE.INVALID , a@example.invalid '})],['a@example.invalid']);
 assert.equal(verifiedFriendEmails({}).size,0);
});
