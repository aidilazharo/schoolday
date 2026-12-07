import {test} from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';const schema=readFileSync(new URL('../../../shared/database/schema.sql',import.meta.url),'utf8');
test('shared messages migrate once and support reactions without publishing drafts',()=>{const db=new DatabaseSync(':memory:');try{db.exec(schema);db.exec("INSERT INTO drafts VALUES('private-test','student','open','private',1)");const n=db.prepare("SELECT count(*) AS n FROM wall_posts WHERE id LIKE 'chat:%'").get()?.n;assert.equal(n,db.prepare('SELECT count(*) AS n FROM space_messages').get()?.n);db.exec(schema);assert.equal(db.prepare("SELECT count(*) AS n FROM wall_posts WHERE id LIKE 'chat:%'").get()?.n,n);assert.equal(db.prepare("SELECT count(*) AS n FROM wall_posts WHERE id='chat:private-test'").get()?.n,0);db.exec("INSERT INTO wall_reactions VALUES('chat:sample-chat-0','open','normal')");db.exec("INSERT INTO wall_comments VALUES('unified-test','chat:sample-chat-0','open','normal','reply',1)");assert.throws(()=>db.exec("INSERT INTO wall_reactions VALUES('chat:sample-chat-11','class','normal')"));}finally{db.close()}});


test('v13 backfills late education messages on upgrade without replacing existing content',()=>{
 const db=new DatabaseSync(':memory:');try{
 db.exec(schema.split('-- Unified timeline v13: backfill messages seeded after earlier migrations.')[0]);
 const ids=['kinder-hello','pg-hello','lecturer-hello'];
 for(const id of ids)assert.equal(db.prepare('SELECT count(*) AS n FROM wall_posts WHERE id=?').get('chat:'+id)?.n,0);
 db.exec("INSERT INTO drafts VALUES('private-upgrade','lecturer','research-group','private',1)");
 db.exec("INSERT INTO wall_reactions VALUES('chat:sample-chat-0','open','normal')");
 db.exec("INSERT INTO wall_comments VALUES('existing-comment','chat:sample-chat-0','open','normal','keep this',1)");
 db.exec("UPDATE points_accounts SET balance=73 WHERE user_id='lecturer'");
 db.exec(schema);db.exec(schema);
 for(const id of ids){const message=db.prepare('SELECT channel_id,author_id,body,created_at FROM space_messages WHERE id=?').get(id);assert.ok(message);assert.deepEqual(db.prepare('SELECT channel_id,author_id,body,created_at FROM wall_posts WHERE id=?').get('chat:'+id),message);}
 assert.equal(db.prepare("SELECT count(*) AS n FROM wall_posts WHERE id LIKE 'chat:%'").get()?.n,db.prepare('SELECT count(*) AS n FROM space_messages').get()?.n);
 assert.equal(db.prepare("SELECT count(*) AS n FROM wall_posts WHERE id='chat:private-upgrade'").get()?.n,0);
 assert.equal(db.prepare("SELECT count(*) AS n FROM drafts WHERE id='private-upgrade'").get()?.n,1);
 assert.equal(db.prepare("SELECT count(*) AS n FROM wall_reactions WHERE post_id='chat:sample-chat-0' AND user_id='normal'").get()?.n,1);
 assert.equal(db.prepare("SELECT body FROM wall_comments WHERE id='existing-comment'").get()?.body,'keep this');
 assert.equal(db.prepare("SELECT balance FROM points_accounts WHERE user_id='lecturer'").get()?.balance,73);
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{db.close()}
});
