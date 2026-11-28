import Foundation
import SQLite3
import CommonCrypto

struct Account: Identifiable { let id:String; let name:String; let email:String; let roles:String }
struct ChatSpace: Identifiable { let id:String; let title:String }
struct LocalDraft: Identifiable { let id:String; let text:String }

final class LocalDatabase {
    private var db: OpaquePointer?
    private let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
    enum Failure: Error { case database }
    init() throws {
        let url = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent("schoolday.sqlite")
        guard sqlite3_open(url.path, &db) == SQLITE_OK else { sqlite3_close(db); throw Failure.database }
        let schema = """
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,sample INTEGER NOT NULL CHECK(sample IN (0,1)),salt TEXT,password_hash TEXT);
CREATE TABLE IF NOT EXISTS roles(user_id TEXT NOT NULL REFERENCES users(id),role TEXT NOT NULL,PRIMARY KEY(user_id,role));
CREATE TABLE IF NOT EXISTS channels(id TEXT PRIMARY KEY,title TEXT NOT NULL,position INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS memberships(user_id TEXT NOT NULL REFERENCES users(id),channel_id TEXT NOT NULL REFERENCES channels(id),PRIMARY KEY(user_id,channel_id));
CREATE TABLE IF NOT EXISTS drafts(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,channel_id TEXT NOT NULL,body TEXT NOT NULL,created_at INTEGER NOT NULL,FOREIGN KEY(user_id,channel_id) REFERENCES memberships(user_id,channel_id));
CREATE INDEX IF NOT EXISTS drafts_scope ON drafts(user_id,channel_id,created_at);
INSERT OR IGNORE INTO channels VALUES ('open','Open Wall',0);
INSERT OR IGNORE INTO channels VALUES ('school','School Wall',1);
INSERT OR IGNORE INTO channels VALUES ('class','Class 5A Wall',2);
INSERT OR IGNORE INTO channels VALUES ('staff','Staff Room',3);
INSERT OR IGNORE INTO channels VALUES ('family','Family Chat',4);
INSERT OR IGNORE INTO channels VALUES ('admin','School Administration',5);
INSERT OR IGNORE INTO users VALUES ('student','Aiman','aiman@example.invalid',1,NULL,NULL);
INSERT OR IGNORE INTO roles VALUES ('student','Student');
INSERT OR IGNORE INTO memberships VALUES ('student','open');
INSERT OR IGNORE INTO memberships VALUES ('student','school');
INSERT OR IGNORE INTO memberships VALUES ('student','class');
INSERT OR IGNORE INTO users VALUES ('teacher','Cikgu Sara','sara@example.invalid',1,NULL,NULL);
INSERT OR IGNORE INTO roles VALUES ('teacher','Teacher');
INSERT OR IGNORE INTO memberships VALUES ('teacher','open');
INSERT OR IGNORE INTO memberships VALUES ('teacher','school');
INSERT OR IGNORE INTO memberships VALUES ('teacher','class');
INSERT OR IGNORE INTO memberships VALUES ('teacher','staff');
INSERT OR IGNORE INTO users VALUES ('parent','Encik Farid','farid@example.invalid',1,NULL,NULL);
INSERT OR IGNORE INTO roles VALUES ('parent','Parent');
INSERT OR IGNORE INTO memberships VALUES ('parent','open');
INSERT OR IGNORE INTO memberships VALUES ('parent','school');
INSERT OR IGNORE INTO memberships VALUES ('parent','family');
INSERT OR IGNORE INTO users VALUES ('dual','Puan Nadia','nadia@example.invalid',1,NULL,NULL);
INSERT OR IGNORE INTO roles VALUES ('dual','Parent');
INSERT OR IGNORE INTO roles VALUES ('dual','Teacher');
INSERT OR IGNORE INTO memberships VALUES ('dual','open');
INSERT OR IGNORE INTO memberships VALUES ('dual','school');
INSERT OR IGNORE INTO memberships VALUES ('dual','class');
INSERT OR IGNORE INTO memberships VALUES ('dual','staff');
INSERT OR IGNORE INTO memberships VALUES ('dual','family');
INSERT OR IGNORE INTO users VALUES ('admin','School Admin','admin@example.invalid',1,NULL,NULL);
INSERT OR IGNORE INTO roles VALUES ('admin','School Admin');
INSERT OR IGNORE INTO memberships VALUES ('admin','open');
INSERT OR IGNORE INTO memberships VALUES ('admin','school');
INSERT OR IGNORE INTO memberships VALUES ('admin','staff');
INSERT OR IGNORE INTO memberships VALUES ('admin','admin');
INSERT OR IGNORE INTO users VALUES ('normal','Normal User','member@example.invalid',0,'7b3a762d993c1ae5645c8922c2b73af0','d0e7d639ac57271cad1b068ce5b6292386493ab34b24b263f71eb434e007ad87');
INSERT OR IGNORE INTO roles VALUES ('normal','Member');
INSERT OR IGNORE INTO memberships VALUES ('normal','open');
CREATE TABLE IF NOT EXISTS user_nicknames(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,nickname TEXT NOT NULL CHECK(length(trim(nickname))>0));
UPDATE users SET name='Muhammad Aiman Hakim' WHERE id='student' AND name='Aiman';
UPDATE users SET name='Nur Sara Amira' WHERE id='teacher' AND name='Cikgu Sara';
UPDATE users SET name='Ahmad Farid Rahman' WHERE id='parent' AND name='Encik Farid';
UPDATE users SET name='Nur Nadia Sofia' WHERE id='dual' AND name='Puan Nadia';
UPDATE users SET name='Lee Wei Ming' WHERE id='admin' AND name='School Admin';
UPDATE users SET name='Kavitha Devi' WHERE id='normal' AND name='Normal User';
CREATE TABLE IF NOT EXISTS points_accounts(user_id TEXT PRIMARY KEY REFERENCES users(id),balance INTEGER NOT NULL CHECK(balance>=0));
INSERT OR IGNORE INTO points_accounts(user_id,balance) SELECT id,100 FROM users;
CREATE TABLE IF NOT EXISTS wall_posts(id TEXT PRIMARY KEY,channel_id TEXT NOT NULL,author_id TEXT NOT NULL,body TEXT NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 2000),created_at INTEGER NOT NULL,FOREIGN KEY(author_id,channel_id) REFERENCES memberships(user_id,channel_id),UNIQUE(id,channel_id));
CREATE TABLE IF NOT EXISTS wall_comments(id TEXT PRIMARY KEY,post_id TEXT NOT NULL,channel_id TEXT NOT NULL,author_id TEXT NOT NULL,body TEXT NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 500),created_at INTEGER NOT NULL,FOREIGN KEY(post_id,channel_id) REFERENCES wall_posts(id,channel_id),FOREIGN KEY(author_id,channel_id) REFERENCES memberships(user_id,channel_id));
CREATE TABLE IF NOT EXISTS wall_reactions(post_id TEXT NOT NULL,channel_id TEXT NOT NULL,user_id TEXT NOT NULL,PRIMARY KEY(post_id,user_id),FOREIGN KEY(post_id,channel_id) REFERENCES wall_posts(id,channel_id),FOREIGN KEY(user_id,channel_id) REFERENCES memberships(user_id,channel_id));
CREATE INDEX IF NOT EXISTS wall_feed ON wall_posts(channel_id,created_at);
INSERT OR IGNORE INTO wall_posts VALUES('seed-open','open','admin','Welcome to Schoolday!',1795824000000);
INSERT OR IGNORE INTO wall_posts VALUES('seed-school','school','admin','Welcome to our school community.',1795824000000);
INSERT OR IGNORE INTO wall_posts VALUES('seed-class','class','teacher','Remember your mathematics workbook tomorrow.',1795824000000);
CREATE TABLE IF NOT EXISTS space_messages(id TEXT PRIMARY KEY,channel_id TEXT NOT NULL,author_id TEXT NOT NULL,body TEXT NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 500),created_at INTEGER NOT NULL,FOREIGN KEY(author_id,channel_id) REFERENCES memberships(user_id,channel_id));
CREATE INDEX IF NOT EXISTS space_message_order ON space_messages(channel_id,created_at);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-0','open','student','Hi everyone! Looking forward to sports day.',1795824120000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-1','open','teacher','Welcome! Please keep our community friendly.',1795824240000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-2','open','normal','Hello, glad to join the community.',1795824360000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-3','open','parent','Thanks for the updates.',1795824480000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-4','open','dual','Happy to help with school activities.',1795824600000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-5','open','admin','Please check the school calendar for announcements.',1795824720000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-6','school','admin','The school activity schedule is ready.',1795824840000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-7','school','parent','Thank you for sharing.',1795824960000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-8','school','student','Can we join the science club?',1795825080000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-9','school','teacher','Yes, please register with your class teacher.',1795825200000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-10','school','dual','I can help with the registration.',1795825320000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-11','class','student','Good morning, teacher!',1795825440000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-12','class','teacher','Good morning. Please bring your workbook.',1795825560000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-13','class','dual','Remember to complete page 25.',1795825680000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-14','class','student','Thank you, teacher!',1795825800000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-15','family','parent','See you after school.',1795825920000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-16','family','dual','I will pick up the books on the way.',1795826040000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-17','staff','teacher','I have prepared the lesson materials.',1795826160000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-18','staff','dual','I can review them this afternoon.',1795826280000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-19','staff','admin','Thank you for coordinating.',1795826400000);
INSERT OR IGNORE INTO space_messages VALUES('sample-chat-20','admin','admin','The next administration meeting is on Monday.',1795826520000);
INSERT OR IGNORE INTO wall_posts VALUES('sample-post-0','open','student','Science club: our team has finished the model!',1795824300000);
INSERT OR IGNORE INTO wall_posts VALUES('sample-post-1','open','normal','Community notice: happy to join the school activity group.',1795824540000);
INSERT OR IGNORE INTO wall_posts VALUES('sample-post-2','open','parent','Volunteer invitation: families are welcome to help at the next event.',1795824780000);
INSERT OR IGNORE INTO wall_posts VALUES('sample-post-3','school','dual','Reminder: bring reusable water bottles for school activities.',1795825020000);
INSERT OR IGNORE INTO wall_posts VALUES('sample-post-4','class','teacher','Mathematics assignment: complete page 25 before the next lesson.',1795825260000);
INSERT OR IGNORE INTO wall_posts VALUES('sample-post-5','staff','admin','Staff announcement: please review the upcoming activity plan.',1795825500000);
INSERT OR IGNORE INTO wall_posts VALUES('sample-post-6','family','parent','Family reminder: bring the library books tomorrow.',1795825740000);
INSERT OR IGNORE INTO wall_posts VALUES('sample-post-7','admin','admin','Administration update: review the school calendar.',1795825980000);
INSERT OR IGNORE INTO wall_posts VALUES('sample-post-8','staff','teacher','Lesson resources are ready for the next meeting.',1795826220000);
INSERT OR IGNORE INTO wall_comments VALUES('sample-comment-0','sample-post-4','class','student','Thank you, teacher.',1795826400000);
INSERT OR IGNORE INTO wall_comments VALUES('sample-comment-1','sample-post-2','open','dual','I would be happy to help.',1795826460000);
CREATE TABLE IF NOT EXISTS seed_markers(id TEXT PRIMARY KEY);
INSERT OR IGNORE INTO wall_reactions SELECT 'sample-post-4','class','student' WHERE NOT EXISTS(SELECT 1 FROM seed_markers WHERE id='timeline-v4');
INSERT OR IGNORE INTO wall_reactions SELECT 'sample-post-2','open','normal' WHERE NOT EXISTS(SELECT 1 FROM seed_markers WHERE id='timeline-v4');
INSERT OR IGNORE INTO seed_markers VALUES('timeline-v4');
CREATE TABLE IF NOT EXISTS demographics(user_id TEXT PRIMARY KEY REFERENCES users(id),age INTEGER NOT NULL CHECK(age BETWEEN 5 AND 120));
INSERT OR IGNORE INTO users VALUES('child8','Nur Hana Rahman','child8@example.invalid',1,NULL,NULL);
INSERT OR IGNORE INTO roles VALUES('child8','Student');
INSERT OR IGNORE INTO memberships VALUES('child8','open');
INSERT OR IGNORE INTO memberships VALUES('child8','school');
INSERT OR IGNORE INTO memberships VALUES('child8','family');
INSERT OR IGNORE INTO space_messages VALUES('hello-child8','open','child8','Hello everyone!',1795827600000);
INSERT OR IGNORE INTO wall_posts VALUES('post-child8','open','child8','Looking forward to school activities!',1795827660000);
INSERT OR IGNORE INTO users VALUES('child15','Muhammad Danish Rahman','child15@example.invalid',1,NULL,NULL);
INSERT OR IGNORE INTO roles VALUES('child15','Student');
INSERT OR IGNORE INTO memberships VALUES('child15','open');
INSERT OR IGNORE INTO memberships VALUES('child15','school');
INSERT OR IGNORE INTO memberships VALUES('child15','family');
INSERT OR IGNORE INTO space_messages VALUES('hello-child15','open','child15','Hello everyone!',1795827600000);
INSERT OR IGNORE INTO wall_posts VALUES('post-child15','open','child15','Looking forward to school activities!',1795827660000);
INSERT OR IGNORE INTO memberships VALUES('student','family');
INSERT OR IGNORE INTO demographics VALUES('student',11),('child8',8),('child15',15),('teacher',34),('parent',40),('dual',38),('admin',45),('normal',30);
CREATE TABLE IF NOT EXISTS family_links(parent_id TEXT NOT NULL REFERENCES users(id),child_id TEXT NOT NULL REFERENCES users(id),PRIMARY KEY(parent_id,child_id),CHECK(parent_id<>child_id));
INSERT OR IGNORE INTO family_links VALUES('parent','student'),('dual','student'),('parent','child8'),('dual','child8'),('parent','child15'),('dual','child15');
INSERT OR IGNORE INTO points_accounts SELECT id,100 FROM users;
CREATE TABLE IF NOT EXISTS avatars(user_id TEXT PRIMARY KEY REFERENCES users(id),style TEXT NOT NULL CHECK(style IN ('initials','star','leaf','book','cat','rocket')));
CREATE TABLE IF NOT EXISTS quiz_permissions(child_id TEXT PRIMARY KEY REFERENCES users(id),enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),parent_id TEXT NOT NULL,FOREIGN KEY(parent_id,child_id) REFERENCES family_links(parent_id,child_id));
CREATE TABLE IF NOT EXISTS quiz_questions(id TEXT PRIMARY KEY,min_age INTEGER,max_age INTEGER,prompt TEXT,a TEXT,b TEXT,c TEXT,d TEXT,correct INTEGER);
INSERT OR IGNORE INTO quiz_questions VALUES('q8',5,9,'What is 7 + 5?','10','11','12','13',2),('q11',10,12,'What is 3 × 8?','18','21','24','28',2),('q15',13,17,'Solve 2x + 6 = 20.','5','6','7','8',2),('qadult',18,120,'Which is renewable energy?','Coal','Oil','Solar','Gas',2);
CREATE TABLE IF NOT EXISTS quiz_attempts(user_id TEXT REFERENCES users(id),question_id TEXT REFERENCES quiz_questions(id),status TEXT NOT NULL CHECK(status IN ('correct','skipped')),PRIMARY KEY(user_id,question_id));
CREATE TABLE IF NOT EXISTS identity_tokens(user_id TEXT PRIMARY KEY REFERENCES users(id),token TEXT NOT NULL UNIQUE);
INSERT OR IGNORE INTO identity_tokens SELECT id,lower(hex(randomblob(16))) FROM users;
CREATE TABLE IF NOT EXISTS identity_requests(actor TEXT REFERENCES users(id),target TEXT REFERENCES users(id),kind TEXT CHECK(kind IN ('friend','parent')),status TEXT DEFAULT 'pending' CHECK(status IN ('pending','accepted')),PRIMARY KEY(actor,target,kind),CHECK(actor<>target));
CREATE TABLE IF NOT EXISTS attendance_demo(student TEXT REFERENCES users(id),day TEXT NOT NULL,staff TEXT REFERENCES users(id),PRIMARY KEY(student,day));
CREATE TABLE IF NOT EXISTS point_activity(id TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id),delta INTEGER NOT NULL,reason TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS feature_actions(id TEXT PRIMARY KEY,actor TEXT NOT NULL REFERENCES users(id),kind TEXT NOT NULL CHECK(kind IN ('buy','transfer','avatar','permission','answer','skip','friend','parent','attendance','accept')),target TEXT NOT NULL DEFAULT '',amount INTEGER NOT NULL DEFAULT 0,value TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS feature_buy AFTER INSERT ON feature_actions WHEN NEW.kind='buy' BEGIN SELECT CASE WHEN NOT (NEW.amount IN (100,200,500) AND EXISTS(SELECT 1 FROM demographics WHERE user_id=NEW.actor AND age>=18)) THEN RAISE(ABORT,'Adult demo purchase only') END;UPDATE points_accounts SET balance=balance+NEW.amount WHERE user_id=NEW.actor AND balance+NEW.amount<=1000000000; SELECT CASE WHEN NOT (changes()=1) THEN RAISE(ABORT,'Invalid balance') END;INSERT INTO point_activity VALUES(NEW.id||'',NEW.actor,NEW.amount,'Demo purchase',NEW.created_at); END;
CREATE TRIGGER IF NOT EXISTS feature_transfer AFTER INSERT ON feature_actions WHEN NEW.kind='transfer' BEGIN SELECT CASE WHEN NOT (EXISTS(SELECT 1 FROM family_links f JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=NEW.actor AND f.child_id=NEW.target) AND NEW.amount BETWEEN 1 AND 1000000) THEN RAISE(ABORT,'Linked parent required') END;UPDATE points_accounts SET balance=balance-NEW.amount WHERE user_id=NEW.actor AND balance>=NEW.amount; SELECT CASE WHEN NOT (changes()=1) THEN RAISE(ABORT,'Insufficient points') END;UPDATE points_accounts SET balance=balance+NEW.amount WHERE user_id=NEW.target AND balance+NEW.amount<=1000000000; SELECT CASE WHEN NOT (changes()=1) THEN RAISE(ABORT,'Invalid balance') END;INSERT INTO point_activity VALUES(NEW.id||'-out',NEW.actor,-NEW.amount,'Transfer to child',NEW.created_at);INSERT INTO point_activity VALUES(NEW.id||'-in',NEW.target,NEW.amount,'Transfer from parent',NEW.created_at); END;
CREATE TRIGGER IF NOT EXISTS feature_avatar AFTER INSERT ON feature_actions WHEN NEW.kind='avatar' BEGIN SELECT CASE WHEN NOT (NEW.value IN ('initials','star','leaf','book','cat','rocket') AND NEW.value<>COALESCE((SELECT style FROM avatars WHERE user_id=NEW.actor),'initials')) THEN RAISE(ABORT,'Choose a different avatar') END;UPDATE points_accounts SET balance=balance-10 WHERE user_id=NEW.actor AND balance>=10; SELECT CASE WHEN NOT (changes()=1) THEN RAISE(ABORT,'Insufficient points') END;INSERT OR REPLACE INTO avatars VALUES(NEW.actor,NEW.value);INSERT INTO point_activity VALUES(NEW.id||'',NEW.actor,-10,'Avatar change',NEW.created_at); END;
CREATE TRIGGER IF NOT EXISTS feature_permission AFTER INSERT ON feature_actions WHEN NEW.kind='permission' BEGIN SELECT CASE WHEN NOT (EXISTS(SELECT 1 FROM family_links f JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=NEW.actor AND f.child_id=NEW.target) AND NEW.amount IN (0,1)) THEN RAISE(ABORT,'Linked parent required') END;INSERT OR REPLACE INTO quiz_permissions VALUES(NEW.target,NEW.amount,NEW.actor); END;
CREATE TRIGGER IF NOT EXISTS feature_answer AFTER INSERT ON feature_actions WHEN NEW.kind='answer' BEGIN SELECT CASE WHEN NOT (EXISTS(SELECT 1 FROM quiz_questions q JOIN demographics d ON d.user_id=NEW.actor AND d.age BETWEEN q.min_age AND q.max_age WHERE q.id=NEW.target) AND NOT EXISTS(SELECT 1 FROM quiz_attempts WHERE user_id=NEW.actor AND question_id=NEW.target) AND EXISTS(SELECT 1 FROM quiz_questions WHERE id=NEW.target AND correct=NEW.amount)) THEN RAISE(ABORT,'Incorrect answer or quiz unavailable') END;INSERT INTO quiz_attempts VALUES(NEW.actor,NEW.target,'correct'); END;
CREATE TRIGGER IF NOT EXISTS feature_skip AFTER INSERT ON feature_actions WHEN NEW.kind='skip' BEGIN SELECT CASE WHEN NOT (EXISTS(SELECT 1 FROM quiz_questions q JOIN demographics d ON d.user_id=NEW.actor AND d.age BETWEEN q.min_age AND q.max_age WHERE q.id=NEW.target) AND NOT EXISTS(SELECT 1 FROM quiz_attempts WHERE user_id=NEW.actor AND question_id=NEW.target) AND EXISTS(SELECT 1 FROM quiz_permissions WHERE child_id=NEW.actor AND enabled=1)) THEN RAISE(ABORT,'Parent permission required') END;UPDATE points_accounts SET balance=balance-5 WHERE user_id=NEW.actor AND balance>=5; SELECT CASE WHEN NOT (changes()=1) THEN RAISE(ABORT,'Insufficient points') END;INSERT INTO quiz_attempts VALUES(NEW.actor,NEW.target,'skipped');INSERT INTO point_activity VALUES(NEW.id||'',NEW.actor,-5,'Quiz skip',NEW.created_at); END;
CREATE TRIGGER IF NOT EXISTS feature_friend AFTER INSERT ON feature_actions WHEN NEW.kind='friend' BEGIN SELECT CASE WHEN NOT (NEW.actor<>NEW.target AND EXISTS(SELECT 1 FROM identity_tokens WHERE user_id=NEW.target AND token=NEW.value)) THEN RAISE(ABORT,'Unknown identity') END;INSERT OR IGNORE INTO identity_requests VALUES(NEW.actor,NEW.target,'friend','pending'); END;
CREATE TRIGGER IF NOT EXISTS feature_parent AFTER INSERT ON feature_actions WHEN NEW.kind='parent' BEGIN SELECT CASE WHEN NOT (NEW.actor<>NEW.target AND EXISTS(SELECT 1 FROM identity_tokens WHERE user_id=NEW.target AND token=NEW.value) AND EXISTS(SELECT 1 FROM roles WHERE user_id=NEW.actor AND role='Parent') AND EXISTS(SELECT 1 FROM roles WHERE user_id=NEW.target AND role='Student')) THEN RAISE(ABORT,'Parent request requires student identity') END;INSERT OR IGNORE INTO identity_requests VALUES(NEW.actor,NEW.target,'parent','pending'); END;
CREATE TRIGGER IF NOT EXISTS feature_attendance AFTER INSERT ON feature_actions WHEN NEW.kind='attendance' BEGIN SELECT CASE WHEN NOT (NEW.actor<>NEW.target AND EXISTS(SELECT 1 FROM identity_tokens WHERE user_id=NEW.target AND token=NEW.value) AND EXISTS(SELECT 1 FROM roles WHERE user_id=NEW.actor AND role IN ('Teacher','School Admin')) AND EXISTS(SELECT 1 FROM roles WHERE user_id=NEW.target AND role='Student') AND EXISTS(SELECT 1 FROM memberships WHERE user_id=NEW.actor AND channel_id='school') AND EXISTS(SELECT 1 FROM memberships WHERE user_id=NEW.target AND channel_id='school')) THEN RAISE(ABORT,'School staff and student required') END;INSERT OR IGNORE INTO attendance_demo VALUES(NEW.target,date(NEW.created_at/1000,'unixepoch','localtime'),NEW.actor); END;
CREATE TRIGGER IF NOT EXISTS feature_accept AFTER INSERT ON feature_actions WHEN NEW.kind='accept' BEGIN SELECT CASE WHEN NOT (EXISTS(SELECT 1 FROM identity_requests WHERE actor=NEW.target AND target=NEW.actor AND kind='friend' AND status='pending')) THEN RAISE(ABORT,'Incoming friend request required') END;UPDATE identity_requests SET status='accepted' WHERE actor=NEW.target AND target=NEW.actor AND kind='friend'; END;
INSERT OR IGNORE INTO wall_posts(id,channel_id,author_id,body,created_at) SELECT 'chat:'||id,channel_id,author_id,body,created_at FROM space_messages;
CREATE TABLE IF NOT EXISTS workspace_drafts(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES users(id),kind TEXT NOT NULL CHECK(kind IN ('Quiz','Certificates','Calendar')),title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 120),details TEXT NOT NULL CHECK(length(trim(details)) BETWEEN 1 AND 4000),created_at INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS workspace_drafts_staff BEFORE INSERT ON workspace_drafts BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM roles WHERE user_id=NEW.owner_id AND role IN ('Teacher','School Admin')) THEN RAISE(ABORT,'Staff role required') END; END;
CREATE TABLE IF NOT EXISTS gate_policies(id TEXT PRIMARY KEY,parent_id TEXT NOT NULL REFERENCES users(id),child_id TEXT NOT NULL REFERENCES users(id),mask INTEGER NOT NULL CHECK(typeof(mask)='integer' AND mask BETWEEN 0 AND 7),minutes INTEGER NOT NULL CHECK(minutes IN (15,30,60)),FOREIGN KEY(parent_id,child_id) REFERENCES family_links(parent_id,child_id));
CREATE TRIGGER IF NOT EXISTS gate_policy_parent BEFORE INSERT ON gate_policies BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM roles WHERE user_id=NEW.parent_id AND role='Parent') OR NOT EXISTS(SELECT 1 FROM family_links WHERE parent_id=NEW.parent_id AND child_id=NEW.child_id) OR NOT EXISTS(SELECT 1 FROM demographics WHERE user_id=NEW.child_id AND age<18) THEN RAISE(ABORT,'Linked parent of a minor required') END; END;
CREATE TABLE IF NOT EXISTS gate_grants(id TEXT PRIMARY KEY,child_id TEXT NOT NULL REFERENCES users(id),policy_id TEXT NOT NULL REFERENCES gate_policies(id),question_id TEXT NOT NULL REFERENCES quiz_questions(id),answer INTEGER NOT NULL CHECK(answer BETWEEN -1 AND 3),created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER)*1000));
CREATE TRIGGER IF NOT EXISTS gate_grant_validate BEFORE INSERT ON gate_grants BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM gate_policies p WHERE p.id=NEW.policy_id AND p.child_id=NEW.child_id AND p.mask>0 AND p.rowid=(SELECT MAX(rowid) FROM gate_policies WHERE child_id=NEW.child_id)) OR NOT EXISTS(SELECT 1 FROM quiz_questions q JOIN demographics d ON d.user_id=NEW.child_id AND d.age BETWEEN q.min_age AND q.max_age AND d.age<18 WHERE q.id=NEW.question_id AND (q.correct=NEW.answer OR (NEW.answer=-1 AND EXISTS(SELECT 1 FROM quiz_permissions WHERE child_id=NEW.child_id AND enabled=1) AND EXISTS(SELECT 1 FROM points_accounts WHERE user_id=NEW.child_id AND balance>=5)))) THEN RAISE(ABORT,'Quiz answer or parent permission required') END; END;
INSERT OR IGNORE INTO users VALUES('university','Nur Alya Sofea','alya@example.invalid',1,NULL,NULL);
INSERT OR IGNORE INTO roles VALUES('university','Student');
INSERT OR IGNORE INTO channels VALUES('university','University Wall',6);
INSERT OR IGNORE INTO channels VALUES('uni-course','Research Methodology',7);
INSERT OR IGNORE INTO memberships VALUES('university','open'),('university','university'),('university','uni-course');
INSERT OR IGNORE INTO demographics VALUES('university',21);
INSERT OR IGNORE INTO points_accounts VALUES('university',100);
INSERT OR IGNORE INTO identity_tokens VALUES('university',lower(hex(randomblob(16))));
INSERT OR IGNORE INTO space_messages VALUES('uni-welcome','university','university','Hello everyone! Looking forward to the new semester.',1795827720000);
INSERT OR IGNORE INTO wall_posts VALUES('chat:uni-welcome','university','university','Hello everyone! Looking forward to the new semester.',1795827720000);
INSERT OR IGNORE INTO wall_posts VALUES('uni-course-post','uni-course','university','Let us discuss our research proposal and assignment.',1795827780000);
INSERT OR IGNORE INTO channels VALUES('secondary','SMK Cyberjaya',8);
INSERT OR IGNORE INTO memberships VALUES('child15','secondary'),('parent','secondary'),('dual','secondary');
INSERT OR IGNORE INTO wall_posts VALUES('secondary-welcome','secondary','child15','Welcome to our secondary school group!',1795827900000);
CREATE TRIGGER IF NOT EXISTS quiz_permission_minor_insert BEFORE INSERT ON quiz_permissions BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM demographics WHERE user_id=NEW.child_id AND age<18) THEN RAISE(ABORT,'Minor student required') END; END;
CREATE TRIGGER IF NOT EXISTS quiz_permission_minor_update BEFORE UPDATE ON quiz_permissions BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM demographics WHERE user_id=NEW.child_id AND age<18) THEN RAISE(ABORT,'Minor student required') END; END;
CREATE TRIGGER IF NOT EXISTS quiz_skip_minor BEFORE INSERT ON feature_actions WHEN NEW.kind='skip' BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM demographics WHERE user_id=NEW.actor AND age<18) THEN RAISE(ABORT,'Minor student required') END; END;
DROP TRIGGER IF EXISTS feature_attendance;
CREATE TRIGGER IF NOT EXISTS feature_attendance AFTER INSERT ON feature_actions WHEN NEW.kind='attendance' BEGIN SELECT CASE WHEN NOT (NEW.actor<>NEW.target AND EXISTS(SELECT 1 FROM identity_tokens WHERE user_id=NEW.target AND token=NEW.value) AND EXISTS(SELECT 1 FROM roles WHERE user_id=NEW.actor AND role IN ('Teacher','School Admin')) AND EXISTS(SELECT 1 FROM roles WHERE user_id=NEW.target AND role='Student') AND EXISTS(SELECT 1 FROM memberships a JOIN memberships b ON a.channel_id=b.channel_id WHERE a.user_id=NEW.actor AND b.user_id=NEW.target AND a.channel_id IN ('school','secondary','university') AND NOT (b.user_id='child15' AND b.channel_id='school'))) THEN RAISE(ABORT,'Staff and student must share an institution') END;INSERT OR IGNORE INTO attendance_demo VALUES(NEW.target,date(NEW.created_at/1000,'unixepoch','localtime'),NEW.actor); END;
DELETE FROM memberships WHERE user_id='child15' AND channel_id='school' AND NOT EXISTS(SELECT 1 FROM drafts WHERE user_id='child15' AND channel_id='school') AND NOT EXISTS(SELECT 1 FROM wall_posts WHERE author_id='child15' AND channel_id='school') AND NOT EXISTS(SELECT 1 FROM wall_comments WHERE author_id='child15' AND channel_id='school') AND NOT EXISTS(SELECT 1 FROM wall_reactions WHERE user_id='child15' AND channel_id='school') AND NOT EXISTS(SELECT 1 FROM space_messages WHERE author_id='child15' AND channel_id='school');
CREATE TABLE IF NOT EXISTS adult_family_demo(parent_id TEXT NOT NULL REFERENCES users(id),adult_id TEXT NOT NULL REFERENCES users(id),PRIMARY KEY(parent_id,adult_id),CHECK(parent_id<>adult_id));
INSERT OR IGNORE INTO adult_family_demo VALUES('parent','university'),('dual','university');
INSERT OR IGNORE INTO users VALUES('kindergarten','Nur Iman Rahman','iman@example.invalid',1,NULL,NULL),('postgraduate','Amir Hakim','amir@example.invalid',1,NULL,NULL),('lecturer','Dr. Farah Ismail','farah@example.invalid',1,NULL,NULL);
INSERT OR IGNORE INTO roles VALUES('kindergarten','Student'),('postgraduate','Student'),('lecturer','Teacher');
INSERT OR IGNORE INTO demographics VALUES('kindergarten',5),('postgraduate',29),('lecturer',42);
INSERT OR IGNORE INTO channels VALUES('kindergarten','Sample kindergarten family group',9),('research-group','Postgraduate research group',10);
INSERT OR IGNORE INTO memberships VALUES('kindergarten','kindergarten'),('parent','kindergarten'),('dual','kindergarten'),('postgraduate','open'),('postgraduate','university'),('postgraduate','research-group'),('lecturer','open'),('lecturer','university'),('lecturer','uni-course'),('lecturer','research-group');
INSERT OR IGNORE INTO family_links VALUES('parent','kindergarten'),('dual','kindergarten');
INSERT OR IGNORE INTO points_accounts SELECT id,100 FROM users;
INSERT OR IGNORE INTO identity_tokens SELECT id,lower(hex(randomblob(16))) FROM users;
INSERT OR IGNORE INTO space_messages VALUES('kinder-hello','kindergarten','kindergarten','Hello! I like drawing.',1795828000000),('pg-hello','research-group','postgraduate','I am preparing my research proposal.',1795828000001),('lecturer-hello','research-group','lecturer','Welcome to our research discussion.',1795828000002);
INSERT OR IGNORE INTO wall_posts VALUES('kinder-post','kindergarten','kindergarten','Today I learned about shapes.',1795828060000),('pg-post','research-group','postgraduate','My next milestone is the literature review.',1795828060001),('lecturer-post','research-group','lecturer','Please prepare your research milestones.',1795828060002);
UPDATE quiz_questions SET min_age=7 WHERE id='q8' AND min_age=5;
INSERT OR IGNORE INTO quiz_questions VALUES('qkind',5,6,'Which number comes after 2?','1','3','5','7',1);
CREATE TABLE IF NOT EXISTS education_contexts(user_id TEXT NOT NULL REFERENCES users(id),level TEXT NOT NULL CHECK(level IN ('personal','family','kindergarten','primary','secondary','foundation','tvet','undergraduate','postgraduate','alumni')),institution TEXT NOT NULL,role TEXT NOT NULL,PRIMARY KEY(user_id,level,institution,role),FOREIGN KEY(user_id,role) REFERENCES roles(user_id,role));
INSERT OR IGNORE INTO education_contexts VALUES ('student','primary','SK Cyberjaya','Student'),('child8','primary','SK Cyberjaya','Student'),('child15','secondary','SMK Cyberjaya','Student'),('teacher','primary','SK Cyberjaya','Teacher'),('parent','family','Multiple institutions','Parent'),('dual','family','Multiple institutions','Parent'),('dual','primary','SK Cyberjaya','Teacher'),('admin','primary','SK Cyberjaya','School Admin'),('normal','personal','Personal','Member'),('university','undergraduate','Universiti Malaya','Student'),('kindergarten','kindergarten','Sample kindergarten','Student'),('postgraduate','postgraduate','Universiti Malaya','Student'),('lecturer','postgraduate','Universiti Malaya','Teacher');
-- Unified timeline v13: backfill messages seeded after earlier migrations.
INSERT OR IGNORE INTO wall_posts(id,channel_id,author_id,body,created_at) SELECT 'chat:'||id,channel_id,author_id,body,created_at FROM space_messages;
-- v14: local consent, minor contact and unlock guards.
CREATE TABLE IF NOT EXISTS adult_consent_events(id TEXT PRIMARY KEY,parent_id TEXT NOT NULL,adult_id TEXT NOT NULL,actor_id TEXT NOT NULL REFERENCES users(id),kind TEXT NOT NULL CHECK(kind IN ('requested','approved','rejected','revoked')),created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER)*1000),FOREIGN KEY(parent_id,adult_id) REFERENCES adult_family_demo(parent_id,adult_id));
CREATE INDEX IF NOT EXISTS adult_consent_pair ON adult_consent_events(parent_id,adult_id);
CREATE VIEW IF NOT EXISTS adult_consent_current AS SELECT e.parent_id,e.adult_id,e.actor_id,e.created_at,CASE WHEN e.kind IN ('requested','approved') AND e.created_at+2592000000<=CAST(strftime('%s','now') AS INTEGER)*1000 THEN 'expired' ELSE e.kind END AS status FROM adult_consent_events e WHERE e.rowid=(SELECT MAX(x.rowid) FROM adult_consent_events x WHERE x.parent_id=e.parent_id AND x.adult_id=e.adult_id);
CREATE TRIGGER IF NOT EXISTS adult_consent_validate BEFORE INSERT ON adult_consent_events BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM adult_family_demo f JOIN demographics a ON a.user_id=f.adult_id AND a.age>=18 JOIN demographics p ON p.user_id=f.parent_id AND p.age>=18 JOIN roles r ON r.user_id=f.parent_id AND r.role='Parent' WHERE f.parent_id=NEW.parent_id AND f.adult_id=NEW.adult_id) THEN RAISE(ABORT,'Eligible adult family relationship required') END; SELECT CASE WHEN NEW.created_at<>CAST(strftime('%s','now') AS INTEGER)*1000 THEN RAISE(ABORT,'Use local database timestamp') END; SELECT CASE WHEN NOT ((NEW.kind='requested' AND NEW.actor_id=NEW.parent_id AND COALESCE((SELECT status FROM adult_consent_current WHERE parent_id=NEW.parent_id AND adult_id=NEW.adult_id),'none') IN ('none','rejected','revoked','expired')) OR (NEW.kind IN ('approved','rejected') AND NEW.actor_id=NEW.adult_id AND EXISTS(SELECT 1 FROM adult_consent_current WHERE parent_id=NEW.parent_id AND adult_id=NEW.adult_id AND status='requested')) OR (NEW.kind='revoked' AND NEW.actor_id IN (NEW.parent_id,NEW.adult_id) AND EXISTS(SELECT 1 FROM adult_consent_current WHERE parent_id=NEW.parent_id AND adult_id=NEW.adult_id AND status IN ('requested','approved')))) THEN RAISE(ABORT,'Invalid consent transition or actor') END; END;
CREATE TRIGGER IF NOT EXISTS adult_consent_no_update BEFORE UPDATE ON adult_consent_events BEGIN SELECT RAISE(ABORT,'Consent events cannot be edited'); END;
CREATE VIEW IF NOT EXISTS adult_shared_institutions AS SELECT c.parent_id,c.adult_id,e.institution,e.level FROM adult_consent_current c JOIN education_contexts e ON e.user_id=c.adult_id AND e.role='Student' JOIN adult_family_demo f ON f.parent_id=c.parent_id AND f.adult_id=c.adult_id JOIN roles r ON r.user_id=c.parent_id AND r.role='Parent' JOIN demographics a ON a.user_id=c.adult_id AND a.age>=18 WHERE c.status='approved';
CREATE TRIGGER IF NOT EXISTS family_transfer_minor_guard BEFORE INSERT ON feature_actions WHEN NEW.kind='transfer' BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM demographics WHERE user_id=NEW.target AND age<18) THEN RAISE(ABORT,'Adult transfers require separate authorization') END; END;
CREATE TRIGGER IF NOT EXISTS child_contact_guard BEFORE INSERT ON feature_actions WHEN NEW.kind IN ('friend','accept') BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM demographics WHERE user_id=NEW.actor) OR NOT EXISTS(SELECT 1 FROM demographics WHERE user_id=NEW.target) THEN RAISE(ABORT,'Age verification required') END; SELECT CASE WHEN EXISTS(SELECT 1 FROM demographics WHERE user_id IN (NEW.actor,NEW.target) AND age<18) AND NOT EXISTS(SELECT 1 FROM family_links WHERE (parent_id=NEW.actor AND child_id=NEW.target) OR (parent_id=NEW.target AND child_id=NEW.actor)) AND (EXISTS(SELECT 1 FROM demographics WHERE user_id IN (NEW.actor,NEW.target) AND age<=6) OR NOT EXISTS(SELECT 1 FROM memberships a JOIN memberships b ON a.channel_id=b.channel_id WHERE a.user_id=NEW.actor AND b.user_id=NEW.target AND a.channel_id IN ('school','secondary','class','kindergarten','university','uni-course','research-group'))) THEN RAISE(ABORT,'Minor contact requires an authorized relationship') END; END;
CREATE TRIGGER IF NOT EXISTS gate_active_grant_guard BEFORE INSERT ON gate_grants BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM gate_policies p JOIN family_links f ON f.parent_id=p.parent_id AND f.child_id=p.child_id JOIN roles r ON r.user_id=p.parent_id AND r.role='Parent' WHERE p.id=NEW.policy_id AND p.child_id=NEW.child_id) THEN RAISE(ABORT,'Guardian authorization no longer active') END; SELECT CASE WHEN EXISTS(SELECT 1 FROM gate_grants g JOIN gate_policies p ON p.id=g.policy_id WHERE g.child_id=NEW.child_id AND g.policy_id=NEW.policy_id AND g.created_at+p.minutes*60000>CAST(strftime('%s','now') AS INTEGER)*1000) THEN RAISE(ABORT,'An unlock is already active') END; END;
-- v15: role-scoped local calendar and RSVP.
CREATE TABLE IF NOT EXISTS calendar_scopes(channel_id TEXT PRIMARY KEY REFERENCES channels(id),institution TEXT NOT NULL,guardian_visible INTEGER NOT NULL CHECK(guardian_visible IN (0,1)));
INSERT OR IGNORE INTO calendar_scopes VALUES('school','SK Cyberjaya',1),('class','SK Cyberjaya',0),('secondary','SMK Cyberjaya',1),('kindergarten','Sample kindergarten',1),('university','Universiti Malaya',0),('uni-course','Universiti Malaya',0),('research-group','Universiti Malaya',0);
CREATE VIEW IF NOT EXISTS calendar_scope_access AS SELECT DISTINCT m.user_id,m.channel_id,e.role FROM memberships m JOIN calendar_scopes s ON s.channel_id=m.channel_id JOIN education_contexts e ON e.user_id=m.user_id JOIN roles r ON r.user_id=e.user_id AND r.role=e.role WHERE e.institution=s.institution OR (e.role='Parent' AND e.level='family' AND s.guardian_visible=1 AND EXISTS(SELECT 1 FROM family_links f JOIN demographics d ON d.user_id=f.child_id AND d.age<18 JOIN education_contexts c ON c.user_id=f.child_id AND c.role='Student' AND c.institution=s.institution WHERE f.parent_id=m.user_id));
CREATE TABLE IF NOT EXISTS calendar_events(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL,creator_role TEXT NOT NULL,channel_id TEXT REFERENCES calendar_scopes(channel_id),title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 120),details TEXT NOT NULL CHECK(length(details)<=2000),starts_at INTEGER NOT NULL CHECK(typeof(starts_at)='integer' AND starts_at>0),ends_at INTEGER NOT NULL CHECK(typeof(ends_at)='integer' AND ends_at>starts_at),FOREIGN KEY(owner_id,creator_role) REFERENCES roles(user_id,role));
CREATE INDEX IF NOT EXISTS calendar_events_time ON calendar_events(starts_at,channel_id);
CREATE TRIGGER IF NOT EXISTS calendar_create_scope BEFORE INSERT ON calendar_events WHEN NEW.channel_id IS NOT NULL BEGIN SELECT CASE WHEN NEW.creator_role NOT IN ('Teacher','School Admin') OR NOT EXISTS(SELECT 1 FROM calendar_scope_access WHERE user_id=NEW.owner_id AND channel_id=NEW.channel_id AND role=NEW.creator_role) THEN RAISE(ABORT,'Institution staff membership required') END; END;
CREATE VIEW IF NOT EXISTS calendar_event_access AS SELECT e.id AS event_id,e.owner_id AS user_id,r.role FROM calendar_events e JOIN roles r ON r.user_id=e.owner_id WHERE e.channel_id IS NULL UNION SELECT e.id,a.user_id,a.role FROM calendar_events e JOIN calendar_scope_access a ON a.channel_id=e.channel_id;
CREATE TABLE IF NOT EXISTS calendar_rsvps(event_id TEXT NOT NULL REFERENCES calendar_events(id),user_id TEXT NOT NULL,role TEXT NOT NULL,response TEXT NOT NULL CHECK(response IN ('going','maybe','declined')),PRIMARY KEY(event_id,user_id),FOREIGN KEY(user_id,role) REFERENCES roles(user_id,role));
CREATE TRIGGER IF NOT EXISTS calendar_rsvp_scope BEFORE INSERT ON calendar_rsvps BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM calendar_event_access a JOIN calendar_events e ON e.id=a.event_id WHERE a.event_id=NEW.event_id AND a.user_id=NEW.user_id AND a.role=NEW.role AND e.channel_id IS NOT NULL) THEN RAISE(ABORT,'Event membership required') END; END;
CREATE TRIGGER IF NOT EXISTS calendar_rsvp_update_scope BEFORE UPDATE ON calendar_rsvps BEGIN SELECT CASE WHEN NEW.event_id<>OLD.event_id OR NEW.user_id<>OLD.user_id OR NOT EXISTS(SELECT 1 FROM calendar_event_access a JOIN calendar_events e ON e.id=a.event_id WHERE a.event_id=NEW.event_id AND a.user_id=NEW.user_id AND a.role=NEW.role AND e.channel_id IS NOT NULL) THEN RAISE(ABORT,'Event membership required') END; END;
-- v16: institution support, paid reactions, local group moderation.
CREATE TABLE IF NOT EXISTS institution_groups(channel_id TEXT PRIMARY KEY REFERENCES channels(id),institution TEXT NOT NULL,logo_key TEXT,kind TEXT NOT NULL CHECK(kind IN ('group','support')));
INSERT OR IGNORE INTO channels VALUES('science-club','Science Club',11),('support-sk','Support - SK Cyberjaya',12),('support-smk','Support - SMK Cyberjaya',13),('support-um','Support - Universiti Malaya',14),('support-kinder','Support - Sample kindergarten',15);
UPDATE channels SET title='Kelas 5 Ruby' WHERE id='class' AND title='Class 5A Wall';
INSERT OR IGNORE INTO institution_groups VALUES('school','SK Cyberjaya','sk','group'),('class','SK Cyberjaya','sk','group'),('staff','SK Cyberjaya','sk','group'),('admin','SK Cyberjaya','sk','group'),('science-club','SK Cyberjaya','sk','group'),('secondary','SMK Cyberjaya','smk','group'),('university','Universiti Malaya','um','group'),('uni-course','Universiti Malaya','um','group'),('research-group','Universiti Malaya','um','group'),('kindergarten','Sample kindergarten',NULL,'group'),('support-sk','SK Cyberjaya','sk','support'),('support-smk','SMK Cyberjaya','smk','support'),('support-um','Universiti Malaya','um','support'),('support-kinder','Sample kindergarten',NULL,'support');
INSERT OR IGNORE INTO memberships SELECT user_id,'science-club' FROM memberships WHERE channel_id='class';
INSERT OR IGNORE INTO memberships SELECT DISTINCT a.user_id,g.channel_id FROM calendar_scope_access a JOIN calendar_scopes s ON s.channel_id=a.channel_id JOIN institution_groups g ON g.institution=s.institution AND g.kind='support' JOIN demographics d ON d.user_id=a.user_id AND d.age>=7;
CREATE TABLE IF NOT EXISTS paid_likes(post_id TEXT NOT NULL,channel_id TEXT NOT NULL,payer TEXT NOT NULL,recipient TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(post_id,payer));
INSERT OR IGNORE INTO paid_likes SELECT r.post_id,r.channel_id,r.user_id,p.author_id,0 FROM wall_reactions r JOIN wall_posts p ON p.id=r.post_id WHERE NOT EXISTS(SELECT 1 FROM seed_markers WHERE id='paid-likes-v16');
INSERT OR IGNORE INTO seed_markers VALUES('paid-likes-v16');
CREATE TABLE IF NOT EXISTS group_bans(id TEXT PRIMARY KEY,channel_id TEXT NOT NULL REFERENCES channels(id),target TEXT NOT NULL REFERENCES users(id),round INTEGER NOT NULL CHECK(round>=1),starts_at INTEGER NOT NULL,ends_at INTEGER NOT NULL CHECK(ends_at>starts_at),UNIQUE(channel_id,target,round));
CREATE TABLE IF NOT EXISTS group_ban_votes(id TEXT PRIMARY KEY,channel_id TEXT NOT NULL REFERENCES channels(id),target TEXT NOT NULL REFERENCES users(id),voter TEXT NOT NULL REFERENCES users(id),round INTEGER NOT NULL,reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 3 AND 500),created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER)*1000),CHECK(voter<>target));
CREATE INDEX IF NOT EXISTS group_ban_votes_scope ON group_ban_votes(channel_id,target,round,created_at);
CREATE VIEW IF NOT EXISTS active_group_bans AS SELECT * FROM group_bans WHERE ends_at>CAST(strftime('%s','now') AS INTEGER)*1000;
CREATE VIEW IF NOT EXISTS eligible_ban_votes AS SELECT v.* FROM group_ban_votes v JOIN memberships m ON m.channel_id=v.channel_id AND m.user_id=v.voter JOIN points_accounts p ON p.user_id=v.voter AND p.balance>=1 WHERE v.created_at>CAST(strftime('%s','now') AS INTEGER)*1000-86400000 AND NOT EXISTS(SELECT 1 FROM active_group_bans b WHERE b.channel_id=v.channel_id AND b.target=v.voter);
CREATE TRIGGER IF NOT EXISTS community_vote_guard BEFORE INSERT ON group_ban_votes BEGIN SELECT CASE WHEN NEW.created_at<>CAST(strftime('%s','now') AS INTEGER)*1000 OR NEW.round<>1+COALESCE((SELECT MAX(round) FROM group_bans WHERE channel_id=NEW.channel_id AND target=NEW.target),0) OR NEW.voter=NEW.target OR NEW.channel_id='family' OR EXISTS(SELECT 1 FROM institution_groups WHERE channel_id=NEW.channel_id AND kind='support') OR NOT EXISTS(SELECT 1 FROM memberships a JOIN memberships b ON a.channel_id=b.channel_id JOIN demographics d ON d.user_id=a.user_id AND d.age>=7 JOIN demographics t ON t.user_id=b.user_id AND t.age>=7 JOIN points_accounts p ON p.user_id=a.user_id AND p.balance>=1 WHERE a.channel_id=NEW.channel_id AND a.user_id=NEW.voter AND b.user_id=NEW.target) OR EXISTS(SELECT 1 FROM active_group_bans WHERE channel_id=NEW.channel_id AND target IN (NEW.voter,NEW.target)) OR EXISTS(SELECT 1 FROM group_ban_votes WHERE channel_id=NEW.channel_id AND target=NEW.target AND voter=NEW.voter AND round=NEW.round AND created_at>CAST(strftime('%s','now') AS INTEGER)*1000-86400000) THEN RAISE(ABORT,'Ineligible, duplicate, or already active ban vote') END; END;
CREATE TRIGGER IF NOT EXISTS community_vote_finalize AFTER INSERT ON group_ban_votes WHEN (SELECT count(DISTINCT voter) FROM eligible_ban_votes WHERE channel_id=NEW.channel_id AND target=NEW.target AND round=NEW.round)>=5 BEGIN INSERT INTO group_bans VALUES(NEW.id,NEW.channel_id,NEW.target,NEW.round,NEW.created_at,NEW.created_at+7200000*(1 << MIN(NEW.round-1,6))); INSERT INTO point_activity SELECT NEW.id||'-ban-'||voter,voter,-1,'Group ban vote',NEW.created_at FROM eligible_ban_votes WHERE channel_id=NEW.channel_id AND target=NEW.target AND round=NEW.round GROUP BY voter ORDER BY MIN(created_at),MIN(id) LIMIT 5; UPDATE points_accounts SET balance=balance-1 WHERE user_id IN (SELECT user_id FROM point_activity WHERE id LIKE NEW.id||'-ban-%'); END;
CREATE TABLE IF NOT EXISTS support_questions(post_id TEXT PRIMARY KEY,channel_id TEXT NOT NULL,asker TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS support_acceptance(post_id TEXT PRIMARY KEY REFERENCES support_questions(post_id),comment_id TEXT NOT NULL UNIQUE,actor TEXT NOT NULL,created_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER)*1000));
CREATE TRIGGER IF NOT EXISTS community_support_question AFTER INSERT ON wall_posts WHEN EXISTS(SELECT 1 FROM institution_groups WHERE channel_id=NEW.channel_id AND kind='support') BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM demographics WHERE user_id=NEW.author_id AND age>=7) THEN RAISE(ABORT,'Support requires eligible membership') END; UPDATE points_accounts SET balance=balance-1 WHERE user_id=NEW.author_id AND balance>=1; SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'Insufficient points to ask') END; INSERT INTO support_questions VALUES(NEW.id,NEW.channel_id,NEW.author_id,NEW.created_at); INSERT INTO point_activity VALUES('ask:'||NEW.id,NEW.author_id,-1,'Support question escrow',NEW.created_at); END;
CREATE TRIGGER IF NOT EXISTS community_support_accept BEFORE INSERT ON support_acceptance BEGIN SELECT CASE WHEN NEW.created_at<>CAST(strftime('%s','now') AS INTEGER)*1000 OR NOT EXISTS(SELECT 1 FROM support_questions q JOIN wall_comments c ON c.id=NEW.comment_id AND c.post_id=q.post_id AND c.channel_id=q.channel_id JOIN memberships m ON m.channel_id=q.channel_id AND m.user_id=NEW.actor JOIN memberships a ON a.channel_id=q.channel_id AND a.user_id=c.author_id WHERE q.post_id=NEW.post_id AND q.asker=NEW.actor AND c.author_id<>q.asker) THEN RAISE(ABORT,'Only the asker may accept another member answer') END; END;
CREATE TRIGGER IF NOT EXISTS community_support_pay AFTER INSERT ON support_acceptance BEGIN UPDATE points_accounts SET balance=balance+1 WHERE user_id=(SELECT author_id FROM wall_comments WHERE id=NEW.comment_id) AND balance<1000000000; SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'Invalid answer recipient balance') END; INSERT INTO point_activity SELECT 'answer:'||NEW.post_id,author_id,1,'Accepted support answer',NEW.created_at FROM wall_comments WHERE id=NEW.comment_id; END;
CREATE TRIGGER IF NOT EXISTS community_like_pay AFTER INSERT ON wall_reactions WHEN NOT EXISTS(SELECT 1 FROM paid_likes WHERE post_id=NEW.post_id AND payer=NEW.user_id) BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM wall_posts WHERE id=NEW.post_id AND channel_id=NEW.channel_id AND author_id<>NEW.user_id) THEN RAISE(ABORT,'Cannot reward own post') END; UPDATE points_accounts SET balance=balance-1 WHERE user_id=NEW.user_id AND balance>=1; SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'Insufficient points to like') END; UPDATE points_accounts SET balance=balance+1 WHERE user_id=(SELECT author_id FROM wall_posts WHERE id=NEW.post_id) AND balance<1000000000; SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'Invalid recipient balance') END; INSERT INTO paid_likes SELECT NEW.post_id,NEW.channel_id,NEW.user_id,author_id,CAST(strftime('%s','now') AS INTEGER)*1000 FROM wall_posts WHERE id=NEW.post_id; INSERT INTO point_activity SELECT 'like:'||NEW.post_id||':'||NEW.user_id||':out',payer,-1,'Post like',created_at FROM paid_likes WHERE post_id=NEW.post_id AND payer=NEW.user_id; INSERT INTO point_activity SELECT 'like:'||NEW.post_id||':'||NEW.user_id||':in',recipient,1,'Post like received',created_at FROM paid_likes WHERE post_id=NEW.post_id AND payer=NEW.user_id; END;
CREATE TRIGGER IF NOT EXISTS community_ban_wall_posts BEFORE INSERT ON wall_posts WHEN EXISTS(SELECT 1 FROM active_group_bans WHERE channel_id=NEW.channel_id AND target=NEW.author_id) AND NOT EXISTS(SELECT 1 FROM wall_posts WHERE id=NEW.id) BEGIN SELECT RAISE(ABORT,'Temporarily banned from posting in this group'); END;
CREATE TRIGGER IF NOT EXISTS community_ban_wall_comments BEFORE INSERT ON wall_comments WHEN EXISTS(SELECT 1 FROM active_group_bans WHERE channel_id=NEW.channel_id AND target=NEW.author_id) AND NOT EXISTS(SELECT 1 FROM wall_comments WHERE id=NEW.id) BEGIN SELECT RAISE(ABORT,'Temporarily banned from posting in this group'); END;
CREATE TRIGGER IF NOT EXISTS community_ban_space_messages BEFORE INSERT ON space_messages WHEN EXISTS(SELECT 1 FROM active_group_bans WHERE channel_id=NEW.channel_id AND target=NEW.author_id) AND NOT EXISTS(SELECT 1 FROM space_messages WHERE id=NEW.id) BEGIN SELECT RAISE(ABORT,'Temporarily banned from posting in this group'); END;
CREATE TRIGGER IF NOT EXISTS community_ban_wall_reactions BEFORE INSERT ON wall_reactions WHEN EXISTS(SELECT 1 FROM active_group_bans WHERE channel_id=NEW.channel_id AND target=NEW.user_id) AND NOT EXISTS(SELECT 1 FROM wall_reactions WHERE post_id=NEW.post_id AND user_id=NEW.user_id) BEGIN SELECT RAISE(ABORT,'Temporarily banned from posting in this group'); END;
CREATE TRIGGER IF NOT EXISTS community_support_legacy_guard BEFORE INSERT ON space_messages WHEN EXISTS(SELECT 1 FROM institution_groups WHERE channel_id=NEW.channel_id AND kind='support') BEGIN SELECT RAISE(ABORT,'Use support question composer'); END;
"""
        guard sqlite3_exec(db, schema, nil, nil, nil) == SQLITE_OK else { sqlite3_close(db); db=nil; throw Failure.database }
    }
    deinit { sqlite3_close(db) }
    func query(_ sql:String, _ args:[String]=[]) throws -> [[String]] {
        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(db,sql,-1,&statement,nil)==SQLITE_OK else { throw Failure.database }
        defer { sqlite3_finalize(statement) }
        for (i,value) in args.enumerated() {
            guard sqlite3_bind_text(statement,Int32(i+1),value,-1,transient)==SQLITE_OK else { throw Failure.database }
        }
        var output:[[String]]=[]
        while true {
            let result=sqlite3_step(statement)
            if result==SQLITE_DONE { return output }
            guard result==SQLITE_ROW else { throw Failure.database }
            output.append((0..<sqlite3_column_count(statement)).map { idx in
                sqlite3_column_text(statement,idx).map { String(cString:$0) } ?? ""
            })
        }
    }
    private let users = "SELECT u.id,u.name,u.email,(SELECT group_concat(role,' + ') FROM (SELECT role FROM roles WHERE user_id=u.id ORDER BY role)) FROM users u"
    func accountById(_ id:String)throws->Account? {try query(users+" WHERE id=?",[id]).first.map{Account(id:$0[0],name:$0[1],email:$0[2],roles:$0[3])}}
    func samples() throws -> [Account] { try query(users+" WHERE sample=1 ORDER BY rowid").map { Account(id:$0[0],name:$0[1],email:$0[2],roles:$0[3]) } }
    func login(email:String,password:String) throws -> Account? {
        guard let row=try query("SELECT id,salt,password_hash FROM users WHERE sample=0 AND email=?",[email.trimmingCharacters(in:.whitespacesAndNewlines).lowercased()]).first else {return nil}
        let hex=Array(row[1]); let salt=stride(from:0,to:hex.count,by:2).compactMap { UInt8(String(hex[$0...$0+1]),radix:16) }
        let secret=Array(password.utf8)
        var hash=[UInt8](repeating:0,count:32)
        let code=secret.withUnsafeBytes { pass in salt.withUnsafeBytes { s in hash.withUnsafeMutableBytes { out in
            CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2),pass.baseAddress?.assumingMemoryBound(to:Int8.self),secret.count,s.baseAddress?.assumingMemoryBound(to:UInt8.self),salt.count,CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),600000,out.baseAddress?.assumingMemoryBound(to:UInt8.self),32)
        }}}
        guard code==kCCSuccess,hash.map({String(format:"%02x",$0)}).joined()==row[2] else {return nil}
        return try query(users+" WHERE id=?",[row[0]]).first.map {Account(id:$0[0],name:$0[1],email:$0[2],roles:$0[3])}
    }
    func nickname(_ user:Account) throws -> String {
        let options=SchooldayNames.options(user.name)
        let saved=try query("SELECT nickname FROM user_nicknames WHERE user_id=?",[user.id]).first?.first
        if let saved=saved,options.contains(saved){return saved}
        return options.first ?? user.name
    }
    func saveNickname(_ user:Account,_ value:String) throws {
        guard let name=try query("SELECT name FROM users WHERE id=?",[user.id]).first?.first,SchooldayNames.options(name).contains(value) else {throw Failure.database}
        _=try query("INSERT OR REPLACE INTO user_nicknames VALUES(?,?)",[user.id,value])
    }
    func spaces(_ user:Account) throws -> [ChatSpace] { try query("SELECT c.id,c.title FROM channels c JOIN memberships m ON m.channel_id=c.id WHERE m.user_id=? ORDER BY c.position",[user.id]).map { ChatSpace(id:$0[0],title:$0[1]) } }
    func drafts(_ user:Account,_ channel:String) throws -> [LocalDraft] { try query("SELECT id,body FROM drafts WHERE user_id=? AND channel_id=? ORDER BY created_at,id",[user.id,channel]).map {LocalDraft(id:$0[0],text:$0[1])} }
    func write(_ user:Account,_ channel:String,_ text:String?) throws {
        guard try spaces(user).contains(where:{$0.id==channel}) else {throw Failure.database}
        if let text=text { _=try query("INSERT INTO drafts VALUES(?,?,?,?,?)",[UUID().uuidString,user.id,channel,text,String(Int64(Date().timeIntervalSince1970*1000))]) }
        else { _=try query("DELETE FROM drafts WHERE user_id=? AND channel_id=?",[user.id,channel]) }
    }
}
