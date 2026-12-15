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
import {friendPolicy,friendPairAllowed} from '../src/friend-policy.mjs';
const policy=friendPolicy({SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS:'a@example.invalid,b@example.invalid',SCHOOLDAY_VERIFIED_STUDENT_FRIEND_COHORTS:JSON.stringify({'s@example.invalid':'teen-13-15','t@example.invalid':'teen-13-15','young@example.invalid':'child-6-9'}),SCHOOLDAY_VERIFIED_FRIEND_RELATIONSHIPS:JSON.stringify([{adult:'a@example.invalid',student:'s@example.invalid',kind:'guardian'},{adult:'b@example.invalid',student:'s@example.invalid',kind:'teacher'}])});
test('accepted friendship requires a real matching row and locks against revocation',async()=>{
 let checked=false;
 const one=async(db,sql,args)=>{checked=true;assert.match(sql,/status='accepted'/);assert.match(sql,/FOR SHARE/);assert.deepEqual(args,['a','b']);return {id:'contact',a_email:'a@example.invalid',b_email:'b@example.invalid'}};
 assert.equal(await acceptedFriend({},one,'a','b',policy),true);assert.equal(checked,true);
 assert.equal(await acceptedFriend({},async()=>undefined,'a','b'),false);
 assert.equal(await acceptedFriend({},()=>{throw Error('unexpected query')},'a',null),false);
});
test('existing independently verified adult policy is not widened by friend requests',()=>{
 assert.deepEqual([...verifiedFriendEmails({SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS:' A@EXAMPLE.INVALID , a@example.invalid '})],['a@example.invalid']);
 assert.equal(verifiedFriendEmails({}).size,0);
});

test('verified peers, guardian and teacher pairs; unknown and unrelated adults fail closed',async()=>{
 assert.equal(policy.decision('a@example.invalid','b@example.invalid'),'allow');
 assert.equal(policy.decision('s@example.invalid','t@example.invalid'),'shared-room');
 assert.equal(policy.decision('s@example.invalid','young@example.invalid'),'deny');
 assert.equal(policy.decision('a@example.invalid','s@example.invalid'),'allow');
 assert.equal(policy.decision('b@example.invalid','s@example.invalid'),'shared-room');
 assert.equal(policy.decision('b@example.invalid','t@example.invalid'),'deny');
 assert.equal(policy.decision('unknown@example.invalid','s@example.invalid'),'deny');
 const a={id:'s',email:'s@example.invalid'},b={id:'t',email:'t@example.invalid'};
 assert.equal(await friendPairAllowed({},async()=>null,a,b,policy),false);
 assert.equal(await friendPairAllowed({},async(_db,sql,args)=>{assert.match(sql,/a.active/);assert.match(sql,/b.active/);assert.deepEqual(args,['s','t']);return {allowed:1}},a,b,policy),true);
 const row=async()=>({id:'contact',a_email:'b@example.invalid',b_email:'t@example.invalid'});
 assert.equal(await acceptedFriend({},row,'b','t',policy),false);
});
