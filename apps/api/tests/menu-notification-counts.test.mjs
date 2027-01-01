import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {createHmac,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createAccountRoutes} from '../src/accounts.mjs';

test('menu counts use exact authenticated account, eligibility, pending actions and full unread ledger',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 const DAY=86400000,now=40*DAY,secret=randomBytes(32).toString('hex');
 const prev=process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS;
 process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS='amy@example.invalid,bob@example.invalid,carl@example.invalid,dave@example.invalid';
 t.after(()=>{if(prev===undefined)delete process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS;else process.env.SCHOOLDAY_PUBLIC_PROFILE_ADULT_EMAILS=prev});
 await db.exec('CREATE TABLE users(id text PRIMARY KEY,email text,name text); CREATE TABLE sessions(digest text PRIMARY KEY,user_id text NOT NULL REFERENCES users(id),expires bigint); CREATE TABLE limits(bucket text PRIMARY KEY,count int,expires bigint)');
 for(const file of ['006-welcome-and-tic-tac-toe','011-notifications','021-connect'])await db.exec(readFileSync(new URL('../migrations/'+file+'.sql',import.meta.url),'utf8'));
 const tokens={};
 for(const id of ['amy','bob','carl','dave','guest']){
  await db.query('INSERT INTO users(id,email,name) VALUES($1,$2,$1)',[id,id+'@example.invalid']);
  tokens[id]=randomBytes(32).toString('hex');
  await db.query('INSERT INTO sessions VALUES($1,$2,$3)',[createHmac('sha256',Buffer.from(secret,'hex')).update('session\0'+tokens[id]).digest('hex'),id,now+DAY]);
 }
 await db.query("INSERT INTO notifications(id,user_id,kind,source_id,created) SELECT 'n'||i,'amy',CASE WHEN i%2=0 THEN 'private' ELSE 'group' END,'m'||i,$1 FROM generate_series(1,125)i",[now-1]);
 await db.query("INSERT INTO notifications(id,user_id,kind,source_id,created,read_at) VALUES('read','amy','group','read',$1,$1),('test','amy','test','test',$1,NULL),('old','amy','private','old',$2,NULL),('foreign','bob','private','foreign',$1,NULL)",[now-1,now-31*DAY]);
 await db.query("INSERT INTO tic_tac_toe_games(id,player_x,player_o,turn,result,created,updated) VALUES('g1','amy','bob','X',NULL,$1,$1),('g2','bob','amy','O',NULL,$1,$1),('wait','amy',NULL,'X',NULL,$1,$1),('other','amy','bob','O',NULL,$1,$1),('finished','amy','bob','X','X',$1,$1),('unrelated','bob','carl','X',NULL,$1,$1)",[now-1]);
 await db.query("INSERT INTO connect_contacts VALUES('ab','amy','bob','accepted',$1),('ca','carl','amy','pending',$1),('ad','amy','dave','pending',$1),('ga','guest','amy','pending',$1),('bc','bob','carl','accepted',$1)",[now-1]);
 await db.query("INSERT INTO connect_meetings VALUES('invite','ab','bob','Upcoming',$1,60,'https://meet.google.com/aaa-bbbb-ccc','pending',$2),('out','ab','amy','Outgoing',$1,60,'https://meet.google.com/aaa-bbbb-ccc','pending',$2),('past','ab','bob','Expired',$3,60,'https://meet.google.com/aaa-bbbb-ccc','pending',$2),('yes','ab','bob','Accepted',$1,60,'https://meet.google.com/aaa-bbbb-ccc','accepted',$2),('foreign-meeting','bc','carl','Foreign',$1,60,'https://meet.google.com/aaa-bbbb-ccc','pending',$2)",[now+DAY,now-1,now-DAY]);
 await db.exec('CREATE ROLE fixture_runtime; GRANT USAGE ON SCHEMA public TO fixture_runtime; GRANT SELECT ON users,sessions,notifications,tic_tac_toe_games,connect_contacts,connect_meetings TO fixture_runtime; GRANT SELECT,INSERT,UPDATE ON limits TO fixture_runtime; GRANT DELETE ON sessions TO fixture_runtime; SET ROLE fixture_runtime');
 let retireDuringRead=false;
 const pool={query:async(sql,args)=>{const r=await db.query(sql,args);if(retireDuringRead&&sql.includes('FROM notifications WHERE user_id=')){retireDuringRead=false;await db.query("DELETE FROM sessions WHERE user_id='amy'");}return {...r,rowCount:r.affectedRows??r.rows.length}}};
 const handler=createAccountRoutes({registrationEnabled:false,restrictLogin:false,clock:()=>now,secret,pool,sendCode:()=>{}});
 const server=createServer((req,res)=>handler(req,res,req.url));server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const path='http://127.0.0.1:'+server.address().port+'/v1/auth/notifications/menu-counts';
 const call=async(actor,expected,method='GET')=>{const res=await fetch(path,{method,headers:{authorization:'Bearer '+tokens[actor],...(expected===undefined?{}:{'x-schoolday-expected-account':expected})}});return {status:res.status,data:await res.json()}};
 assert.equal((await call('amy','bob')).status,409);
 assert.equal((await call('amy',undefined)).status,409);
 assert.equal((await call('amy','amy','POST')).status,405);
 assert.deepEqual(await call('amy','amy'),{status:200,data:{accountId:'amy',counts:{Chats:125,Games:2,Friends:1,Calls:1}}});
 const bob=await call('bob','bob');assert.equal(bob.status,200);assert.equal(bob.data.counts.Chats,1);assert.equal(bob.data.counts.Calls,2);
 assert.deepEqual(await call('guest','guest'),{status:200,data:{accountId:'guest',counts:{Chats:0,Games:0}}});
 await db.exec("RESET ROLE; UPDATE notifications SET read_at=1 WHERE user_id='amy'; UPDATE connect_contacts SET status='revoked' WHERE id='ab'; UPDATE connect_contacts SET status='accepted' WHERE id='ca'; UPDATE tic_tac_toe_games SET turn='O' WHERE id='g1'; SET ROLE fixture_runtime");
 assert.deepEqual(await call('amy','amy'),{status:200,data:{accountId:'amy',counts:{Chats:0,Games:1,Friends:0,Calls:0}}});
 retireDuringRead=true;
 assert.equal((await call('amy','amy')).status,401,'Retirement during the aggregate read cannot return a badge');
 assert.equal((await call('amy','amy')).status,401);
});
