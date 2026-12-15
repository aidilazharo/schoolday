import test from 'node:test';
import assert from 'node:assert/strict';
import {rankingDisplay,rankingView,roomSenderPublicProfile,nameVisible,defaultNameAdults,rankingInstitution,primaryInstitutionSelection} from '../src/leaderboard.mjs';
test('automatic rank views do not expose identity or institutions',()=>{
 const row={id:'private-user',name:'Private Name',institutions:['Private school'],points:'101',rank:'1'};
 const a=rankingView(row,'other','session-a'),b=rankingView(row,'other','session-b');
 assert.equal(a.fullName,'Member 1');assert.equal(a.points,101);assert.deepEqual(a.institutions,[]);
 assert.notEqual(a.id,row.id);assert.notEqual(a.id,b.id);
 assert.equal(rankingView(row,'private-user','session-a').fullName,'PRIVATE NAME');
 assert.deepEqual(rankingView(row,'other','session-a'),a);
});

test('public names require verified adult and explicit consent, with no private attributes',()=>{const r={id:'private-user',name:'Example Person',email:'fixture@example.invalid',name_consent:true,points:100,rank:1};const allowed=new Set([r.email]);const v=rankingView(r,'other','session',allowed);assert.equal(v.fullName,'EXAMPLE PERSON');assert.equal(v.publicProfile,true);assert.equal(v.email,undefined);assert.deepEqual(v.institutions,[]);assert.equal(rankingView({...r,name_consent:false},'other','session',allowed).fullName,'Member 1');assert.equal(rankingView(r,'other','session').fullName,'Member 1')});

test('room sender profile is scoped to the visible message and viewer membership, and respects consent',async()=>{
 const row={id:'private-user',name:'Example Person',email:'fixture@example.invalid',name_consent:true,points:100,rank:12};
 const messageId='12345678-1234-1234-1234-123456789abc';
 let calls=0;
 const options={viewerId:'viewer',roomId:'room',messageId,sessionKey:'session',verifiedAdults:new Set([row.email]),pool:{query:async(sql,args)=>{
  calls++;assert.deepEqual(args,['viewer','room',messageId]);
  for(const fragment of ['msg.sender_id=s.id','msg.room_id=$2','NOT msg.hidden','viewer.user_id=$1','viewer.active','room.active','institution.active'])assert.ok(sql.includes(fragment));
  return {rows:[row]};
 }}};
 const profile=await roomSenderPublicProfile(options);
 assert.equal(profile.fullName,'EXAMPLE PERSON');assert.equal(profile.rank,12);assert.notEqual(profile.id,row.id);assert.equal(profile.email,undefined);
 assert.deepEqual(await roomSenderPublicProfile({...options,verifiedAdults:new Set()}),{fullName:'EXAMPLE PERSON',publicProfile:false});
 assert.deepEqual(await roomSenderPublicProfile({...options,pool:{query:async()=>({rows:[{...row,name_consent:false}]})}}),{fullName:'Schoolday member',publicProfile:false});
 assert.equal(await roomSenderPublicProfile({...options,pool:{query:async()=>({rows:[]})}}),null);
 assert.equal(await roomSenderPublicProfile({...options,messageId:'invalid'}),null);
 assert.equal(calls,2);
});

test('default visibility applies only to independently verified and informed adults without a stored choice',()=>{
 const email='fixture@example.invalid',verified=new Set([email]),defaults=new Set([email]);
 const row={id:'user',name:'Example Person',email,points:100,rank:1,name_consent:null};
 assert.equal(nameVisible(null,email,verified,defaults),true);
 assert.equal(nameVisible(undefined,email,verified,defaults),true);
 assert.equal(nameVisible(false,email,verified,defaults),false);
 assert.equal(nameVisible(true,email,verified,new Set()),true);
 assert.equal(nameVisible(null,email,verified,new Set()),false);
 assert.equal(nameVisible(null,email,new Set(),defaults),false);
 assert.equal(rankingView(row,'viewer','session',verified,defaults).fullName,'EXAMPLE PERSON');
 assert.equal(rankingView({...row,name_consent:false},'viewer','session',verified,defaults).fullName,'Member 1');
});

test('verified adult defaults require notice and preserve explicit opt-outs',()=>{const email='adult@example.invalid';const env={SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS:email};const verified=new Set([email]);assert.equal(nameVisible(null,email,verified,defaultNameAdults(env)),false);const defaults=defaultNameAdults({...env,SCHOOLDAY_PUBLIC_PROFILE_DEFAULT_NOTICE_CONFIRMED:'true'});assert.equal(nameVisible(null,email,verified,defaults),true);assert.equal(nameVisible(false,email,verified,defaults),false);assert.equal(nameVisible(null,email,new Set(),defaults),false)});

test('room-scoped default names are not globally visible and explicit opt-outs remain hidden',async()=>{const row={id:'member',name:'Example Member',email:'fixture@example.invalid',name_consent:null,points:10,rank:2};const args={viewerId:'viewer',roomId:'room',messageId:'12345678-1234-1234-1234-123456789abc',sessionKey:'session',verifiedAdults:new Set(),pool:{query:async()=>({rows:[row]})}};assert.deepEqual(await roomSenderPublicProfile(args),{fullName:'EXAMPLE MEMBER',publicProfile:false});assert.equal(rankingView(row,'viewer','session').fullName,'Member 2');assert.deepEqual(await roomSenderPublicProfile({...args,pool:{query:async()=>({rows:[{...row,name_consent:false}]})}}),{fullName:'Schoolday member',publicProfile:false})});

test('primary institution is only disclosed to its owner or eligible visible ranking member',()=>{const row={id:'member',primary_institution_id:'my-example'},directory={institutions:[{id:'my-example',name:'Example school'}]},hidden={publicProfile:false},visible={publicProfile:true};assert.deepEqual(rankingInstitution(hidden,row,'other',directory),hidden);assert.deepEqual(rankingInstitution(hidden,row,'member',directory).primaryInstitution,{id:'my-example',name:'Example school'});assert.deepEqual(rankingInstitution(visible,row,'other',directory).primaryInstitution,{id:'my-example',name:'Example school'});assert.deepEqual(rankingInstitution(visible,{...row,primary_institution_id:'missing'},'other',directory),visible)});

test('primary institution selection accepts only directory IDs and explicit clearing',()=>{const directory={institutions:[{id:'my-school',name:'School'}]};assert.equal(primaryInstitutionSelection('my-school',directory),'my-school');assert.equal(primaryInstitutionSelection('',directory),null);assert.equal(primaryInstitutionSelection(null,directory),null);assert.equal(primaryInstitutionSelection('fake',directory),undefined);assert.equal(primaryInstitutionSelection(undefined,directory),undefined)});

test('ranking display names are always populated without exposing protected identities',()=>{
 const row={id:'private-user',name:'Private Name',points:101,rank:1};
 const view=rankingView(row,'other','session-a');
 const ranked=rankingDisplay(view,row,'other');
 assert.match(ranked.fullName,/^Learner [0-9A-F]{6}$/);
 assert.equal(ranked.displayName,ranked.fullName);
 assert.equal(ranked.publicProfile,false);
 assert.equal(rankingDisplay(rankingView(row,row.id,'session-a'),row,row.id).fullName,'PRIVATE NAME');
 assert.equal(rankingDisplay(view,row,'other').fullName,ranked.fullName);
 assert.notEqual(rankingDisplay(rankingView(row,'other','session-b'),row,'other').fullName,ranked.fullName);
});
