// Production schema management: reviewed SQL, no runtime DDL, no raw error logging.
import {readFile,readdir,open,mkdir,mkdtemp,lstat,writeFile,rm,unlink} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {constants} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {databaseConfig} from '../src/database.mjs';
const ROLE='schoolday_runtime';
export const REVIEWED=Object.freeze(['001-baseline.sql','002-startup-quiz.sql','003-institution-rooms.sql','004-file-storage.sql','005-community-groups.sql','006-welcome-and-tic-tac-toe.sql','007-awards-records.sql','008-account-family-support.sql','009-learning-records.sql','010-awards-leaderboard.sql','011-notifications.sql','012-sandbox-payments.sql','013-institution-names-mrsm.sql','014-notification-branding.sql','015-group-photo-references.sql','016-production-payment-ledger.sql','017-production-stripe-checkout.sql','018-room-polls.sql','019-subgroup-sessions.sql','020-account-avatars.sql','021-connect.sql','022-room-quiz-and-voter-avatars.sql','023-nric-adult-purchase-eligibility.sql','024-group-video-storage.sql','025-primary-institution.sql','026-room-message-actions.sql','027-room-calls.sql','028-apple-review-demo-user.sql','029-default-primary-institution.sql','030-verified-institution-access.sql','031-institution-moderation.sql','032-institution-moderation-appeals.sql','033-subgroup-cohorts.sql','034-subgroup-categories.sql','035-institution-name-prefixes.sql']);
const DIR=new URL('../migrations/',import.meta.url);
const digest=v=>createHash('sha256').update(v).digest('hex');
const safeCode=e=>/^[0-9A-Z]{5}$/.test(e?.code||'')?e.code:'unknown';
const quote=x=>'"'+x.replaceAll('"','""')+'"';
export const MODERATION_TABLES=Object.freeze([
 'institution_message_reports','institution_moderator_decisions',
 'institution_moderation_appeals','institution_appeal_decisions'
]);
export async function checkModerationPrivileges(db,role=ROLE){
 for(const table of MODERATION_TABLES){
  const {rows:[row]}=await db.query(`SELECT has_any_column_privilege($1,$2,'UPDATE,REFERENCES') OR
      has_table_privilege($1,$2,'DELETE,TRUNCATE,TRIGGER') AS unsafe`,[role,'public.'+table]);
  if(row?.unsafe!==false)throw Error('Unsafe runtime privilege: '+table+' write');
 }
}
const grants=[
 ...MODERATION_TABLES.map(table=>[table,['SELECT','INSERT']]),
 ['schema_migrations',['SELECT']],['users',['SELECT','INSERT','UPDATE']],
 ['sessions',['SELECT','INSERT','DELETE']],['challenges',['SELECT','INSERT','UPDATE','DELETE']],
 ['limits',['SELECT','INSERT','UPDATE']],['conversations',['SELECT','INSERT','UPDATE']],
 ['messages',['SELECT','INSERT']],['startup_quiz_attempts',['SELECT','INSERT']],
 ['institutions',['SELECT','INSERT']],['institution_rooms',['SELECT','INSERT']],
 ['institution_enrollments',['SELECT']],['institution_guardianships',['SELECT']],['institution_guardian_decisions',['SELECT','INSERT']],
 ['institution_room_members',['SELECT','INSERT']],['institution_room_messages',['SELECT','INSERT']],['room_message_reactions',['SELECT','INSERT','DELETE']],['room_message_hides',['SELECT','INSERT']],['room_call_sessions',['SELECT','INSERT','DELETE']],
 ['storage_files',['SELECT','INSERT','DELETE']],['institution_room_photos',['SELECT','INSERT']],['community_admin_votes',['SELECT','INSERT','DELETE']],
 ['tic_tac_toe_games',['SELECT','INSERT','UPDATE']],['award_records',['SELECT','INSERT','DELETE']],['family_links',['SELECT','INSERT']],['support_requests',['SELECT','INSERT']],['learning_records',['SELECT','INSERT','DELETE']],['leaderboard_members',['SELECT','INSERT']],['notifications',['SELECT','INSERT','DELETE']],['notification_devices',['SELECT','INSERT','DELETE']],['notification_deliveries',['SELECT','INSERT','DELETE']],['sandbox_payment_orders',['SELECT','INSERT']],['sandbox_payment_ledger',['SELECT','INSERT']],['sandbox_payment_reversals',['SELECT','INSERT']],['production_payment_orders',['SELECT','INSERT']],['production_payment_adjustments',['SELECT','INSERT']],['production_payment_authorizations',['SELECT']],['production_checkout_intents',['SELECT','INSERT']],['production_wallet_spends',['SELECT','INSERT']],['room_polls',['SELECT','INSERT']],['room_poll_votes',['SELECT','INSERT','DELETE']],['subgroup_templates',['SELECT','INSERT']],['subgroup_sessions',['SELECT','INSERT']],['subgroup_cohorts',['SELECT','INSERT']],['subgroup_events',['INSERT']],
 ['subgroup_details',['SELECT','INSERT']],['subgroup_invites',['SELECT','INSERT','DELETE']],['account_avatars',['SELECT','INSERT','DELETE']],['connect_preferences',['SELECT','INSERT']],['connect_contacts',['SELECT','INSERT']],['connect_meetings',['SELECT','INSERT']]
];
const columns=[...['status','callee_session','answer','expires'].map(c=>['room_call_sessions',c]),['institution_room_messages','hidden'],['room_message_reactions','emoji'],['users','nric_adult_confirmed'],['challenges','nric_adult_confirmed'],['connect_preferences','discoverable'],['connect_contacts','status'],['connect_meetings','status'],['account_avatars','file_id'],['account_avatars','updated'],['subgroup_details','closed'],['institution_room_members','active'],['institution_room_members','can_post'],['production_checkout_intents','checkout_id'],['sandbox_payment_orders','checkout_id'],['sandbox_payment_orders','receipt_id'],['sandbox_payment_orders','status'],['notifications','read_at'],...['user_id','session_digest','subscription','updated','show_institution'].map(c=>['notification_devices',c]),['notification_deliveries','attempts'],['notification_deliveries','next_attempt'],['leaderboard_members','enabled'],['leaderboard_members','updated'],...['title','subject','notes','link','due_date','status','updated'].map(c=>['learning_records',c]),['family_links','recipient_id'],['family_links','status'],['family_links','expires'],['family_links','updated'],['award_records','title'],['award_records','organization'],['award_records','details'],['award_records','status'],['award_records','updated'],['institution_room_members','role'],['institution_room_members','community_admin_retired'],['storage_files','state'],['storage_files','updated']];
const identities=['messages','institution_room_messages','institution_guardian_decisions'];
export async function manifest(directory=DIR){
 const names=(await readdir(directory)).filter(n=>n.endsWith('.sql')).sort();
 if(!names.length||names.some(n=>!/^\d{3}-[a-z0-9-]+\.sql$/.test(n)))throw Error('Invalid migration manifest');
 if(new Set(names.map(n=>n.slice(0,3))).size!==names.length)throw Error('Duplicate migration sequence');
 return Promise.all(names.map(async id=>{const sql=await readFile(new URL(id,directory),'utf8');return {id,sql,checksum:digest(sql)}}));
}
export const planHash=rows=>digest(rows.map(r=>r.id+':'+r.checksum+'\n').join(''));
export function pendingMigrations(rows,installed){
 const map=new Map(installed.map(r=>[r.id,r.checksum]));
 if(map.size!==installed.length)throw Error('Duplicate migration ledger');
 for(const [id,checksum] of map){
  const row=rows.find(x=>x.id===id);
  if(!row||row.checksum!==checksum)throw Error('Migration ledger mismatch: '+(row?.id||'unknown migration'));
 }
 const pending=rows.filter(r=>!map.has(r.id));
 if(pending.length&&rows.slice(rows.indexOf(pending[0])).some(r=>map.has(r.id)))throw Error('Migration ledger has a gap');
 return pending;
}
async function ledger(db){
 const exists=(await db.query("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present")).rows[0].present;
 return exists?(await db.query('SELECT id,checksum FROM public.schema_migrations ORDER BY id')).rows:[];
}
async function permissions(db,apply){
 let missing=0;
 const check=async(sql,args,label)=>{
  if((await db.query(sql,args)).rows[0]?.allowed!==true){console.log('Missing runtime grant: '+label);missing++}
 };
 const role=(await db.query('SELECT rolname,rolsuper,rolcreaterole,rolcreatedb,rolcanlogin FROM pg_roles WHERE rolname=$1',[ROLE])).rows[0];
 if(!role||!role.rolcanlogin||role.rolsuper||role.rolcreaterole||role.rolcreatedb)throw Error('Runtime role missing or elevated');
 if(apply)await db.query('GRANT USAGE ON SCHEMA public TO '+quote(ROLE));
 await check("SELECT has_schema_privilege($1,'public','USAGE') AS allowed",[ROLE],'public USAGE');
 for(const [table,privileges] of grants){
  const relation='public.'+table;
  if(apply)await db.query('GRANT '+privileges.join(', ')+' ON '+relation+' TO '+quote(ROLE));
  for(const privilege of privileges)await check('SELECT has_table_privilege($1,$2,$3) AS allowed',[ROLE,relation,privilege],table+' '+privilege);
 }
 for(const [table,column] of columns){
  if(apply)await db.query('GRANT UPDATE ('+quote(column)+') ON public.'+table+' TO '+quote(ROLE));
  await check("SELECT has_column_privilege($1,$2,$3,'UPDATE') AS allowed",[ROLE,'public.'+table,column],table+'.'+column+' UPDATE');
 }
 for(const table of identities){
  const seq=(await db.query("SELECT pg_get_serial_sequence($1,'seq') AS seq",['public.'+table])).rows[0]?.seq;
  if(!seq){console.log('Missing identity sequence: '+table);missing++;continue}
  // Resolve the server's actual sequence name and quote both identifiers safely.
  const name=(await db.query('SELECT n.nspname AS schema,c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.oid=$1::regclass AND c.relkind=\'S\'',[seq])).rows[0];
  if(!name||name.schema!=='public')throw Error('Unexpected identity sequence');
  if(apply)await db.query('GRANT USAGE ON SEQUENCE '+quote(name.schema)+'.'+quote(name.name)+' TO '+quote(ROLE));
  await check("SELECT has_sequence_privilege($1,$2,'USAGE') AS allowed",[ROLE,seq],table+' identity USAGE');
 }
 // The runtime may never approve a malware scan or modify migration history.
 for(const [sql,args,label] of [
  ["SELECT has_column_privilege($1,'public.storage_files','scan_status','UPDATE') AS allowed",[ROLE],'storage scan approval'],
  ["SELECT has_table_privilege($1,'public.schema_migrations','INSERT,UPDATE,DELETE,TRUNCATE') AS allowed",[ROLE],'migration ledger write'],
  ["SELECT has_schema_privilege($1,'public','CREATE') AS allowed",[ROLE],'schema CREATE']
 ]){
  if((await db.query(sql,args)).rows[0]?.allowed===true)throw Error('Unsafe runtime privilege: '+label);
 }
 // The runtime cannot establish trusted institutional facts, change consent history,
 // issue foreign-key triggers on these records, or truncate/rewrite protections.
 for(const table of ['institution_enrollments','institution_guardianships','institution_guardian_decisions']){
  const relation='public.'+table,decisions=table==='institution_guardian_decisions';
  const privilege=(await db.query(`SELECT has_any_column_privilege($1,$2,$3) OR
      has_table_privilege($1,$2,'DELETE,TRUNCATE,TRIGGER') AS unsafe`,
      [ROLE,relation,decisions?'UPDATE':'INSERT,UPDATE'])).rows[0];
  if(privilege?.unsafe!==false)throw Error('Unsafe runtime privilege: '+table+' write');
 }
 await checkModerationPrivileges(db);
 return missing;
}
// Automatic approval is derived from exact-main CI and a fresh backup, never
// from a stale environment SHA or a manually asserted backup flag.
const ROOT=fileURLToPath(new URL('../../../',import.meta.url));
const BACKUP_ROOT='/var/backups/schoolday';
export function hasPassingMigrationCI(runs,head){
 return Array.isArray(runs)&&runs.some(r=>r.headSha===head&&r.status==='completed'&&r.conclusion==='success');
}
function command(program,args,options={}){
 return execFileSync(program,args,{cwd:ROOT,encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:30000,...options}).trim();
}
function synchronizedMain(){
 const head=command('git',['rev-parse','HEAD']);
 const remote=command('git',['ls-remote','origin','refs/heads/main']).split(/\s+/)[0];
 if(!/^[a-f0-9]{40}$/.test(head)||remote!==head||
    command('git',['branch','--show-current'])!=='main'||
    command('git',['status','--porcelain'])!=='')throw Error('Clean synchronized main required');
 return head;
}
function approvedSource(){
 let head,runs;
 try{head=synchronizedMain()}catch{console.error('Schoolday DB approval: clean synchronized main unavailable');throw Error('Source verification failed')}
 try{runs=JSON.parse(command('gh',['run','list','--repo','aidilazharo/schoolday','--workflow','database-ci.yml','--commit',head,'--branch','main','--event','push','--limit','10','--json','headSha,status,conclusion']))}
 catch{console.error('Schoolday DB approval: database CI query unavailable; check GitHub authentication');throw Error('CI query unavailable')}
 if(!hasPassingMigrationCI(runs,head)){console.error('Schoolday DB approval: waiting for successful exact-main database CI');throw Error('Exact-main database CI has not passed')}
 return head;
}
export function automaticMode(value){
 // A dedicated administrator connection is still required. An explicit no
 // remains the operator's emergency stop; stale manual SHA/backup flags are ignored.
 if(value===undefined||value==='yes')return 'migrate';
 if(value==='no')return 'verify';
 throw Error('SCHOOLDAY_DB_AUTO_MIGRATE must be yes or no');
}
async function freshBackup(config,hash){
 // No URL, password or CA on command lines or in logs. Keep backups outside Git.
 await mkdir(BACKUP_ROOT,{recursive:true,mode:0o700});
 const st=await lstat(BACKUP_ROOT);
 if(!st.isDirectory()||st.uid!==process.getuid?.()||(st.mode&0o077))throw Error('Backup directory must be owner-only');
 const dir=await mkdtemp(join(BACKUP_ROOT,'migration-'));
 const archive=join(dir,'database.dump'),ca=join(dir,'ca.pem');
 try{
  const env={PATH:process.env.PATH||'/usr/bin:/bin',LC_ALL:'C',PGHOST:config.host,
   PGPORT:String(config.port),PGUSER:config.user,PGPASSWORD:config.password,
   PGDATABASE:config.database,PGSSLMODE:'verify-full',PGCONNECT_TIMEOUT:'10',
   PGPASSFILE:'/dev/null',PGSSLROOTCERT:config.ssl.ca?ca:'/etc/ssl/certs/ca-certificates.crt'};
  if(config.ssl.ca)await writeFile(ca,config.ssl.ca,{mode:0o600,flag:'wx'});
  await writeFile(archive,'',{mode:0o600,flag:'wx'});
  const options={env,timeout:600000,stdio:['ignore','ignore','ignore']};
  try{execFileSync('pg_dump',['--format=custom','--no-password','--file',archive],options)}
  catch{console.error('Schoolday DB backup: pg_dump failed; check client/server version, TLS and administrator access');throw Error('Backup command failed')}
  const file=await open(archive,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{if((await file.stat()).size===0)throw Error('Empty backup');await file.sync()}finally{await file.close()}
  // Validate TOC and read/decompress the full archive without writing to a DB.
  try{
   execFileSync('pg_restore',['--list',archive],options);
   execFileSync('pg_restore',['--exit-on-error','--file=/dev/null',archive],options);
  }catch{console.error('Schoolday DB backup: archive verification failed');throw Error('Backup verification failed')}
  await unlink(ca).catch(e=>{if(e.code!=='ENOENT')throw e});
  await writeFile(join(dir,'plan.sha256'),hash+'\n',{mode:0o600,flag:'wx'});
  for(const p of [dir,BACKUP_ROOT]){
   const fd=await open(p,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
   try{await fd.sync()}finally{await fd.close()}
  }
  console.log('Schoolday DB: fresh backup archive verified');
 }catch(e){
  await rm(dir,{recursive:true,force:true}).catch(()=>{});
  throw e;
 }
}
async function automaticApproval(config,hash){
 const head=approvedSource();
 await freshBackup(config,hash);
 if(synchronizedMain()!==head||planHash(await manifest())!==hash)throw Error('Source changed during backup');
 console.log('Schoolday DB: automatically approved plan SHA256: '+hash);
}

async function loadConfig(){
 // No shell sourcing and no admin URL fallback to the API's DATABASE_URL.
 const filename='/etc/schoolday/migration.env';
 let fd;
 try{
  fd=await open(filename,constants.O_RDONLY|constants.O_NOFOLLOW);
  const st=await fd.stat();
  if(!st.isFile()||st.uid!==process.getuid?.()||(st.mode&0o077))throw Error('Migration config must be owner-only');
  // Parse the exact opened file, avoiding a symlink/race on re-open.
  const {parseEnv}=await import('node:util');
  const values=parseEnv(await fd.readFile('utf8'));
  for(const [k,v] of Object.entries(values))if(k.startsWith('SCHOOLDAY_MIGRATION_')||k.startsWith('SCHOOLDAY_DB_')){if(process.env[k]===undefined)process.env[k]=v}
 }catch(e){if(e.code!=='ENOENT')throw e}finally{await fd?.close()}
}
async function main(){
 let mode=process.argv[2]||'check',pool,db,stage='configuration',active='none';
 try{
  if(!['check','migrate','permissions','verify','auto'].includes(mode))throw Error('Invalid database command');
  await loadConfig();
  const url=process.env.SCHOOLDAY_MIGRATION_DATABASE_URL;
  if(!url&&mode==='auto'){console.error('Schoolday DB: dedicated migration administrator connection not configured; automatic recovery blocked');return 1}
  if(!url)throw Error('Dedicated SCHOOLDAY_MIGRATION_DATABASE_URL required');
  if(mode==='auto'){
   mode=automaticMode(process.env.SCHOOLDAY_DB_AUTO_MIGRATE);
   console.log('Schoolday DB automatic mode: '+mode);
  }
  const config=databaseConfig({DATABASE_URL:url,DATABASE_CA_CERT:process.env.SCHOOLDAY_MIGRATION_DATABASE_CA_CERT});
  if(config.database!=='schoolday'||config.user===ROLE||!config.ssl)throw Error('Expected schoolday database and distinct administrator with verified TLS');
  const rows=await manifest(),hash=planHash(rows);
  console.log('Schoolday DB plan SHA256: '+hash);
  const apply=mode==='migrate';
  if(apply){
   const issues=[];
   if(JSON.stringify(rows.map(r=>r.id))!==JSON.stringify(REVIEWED)){
    issues.push('Migration manifest differs from reviewed grant policy; maintainer review required');
    console.error('Local migration manifest: '+rows.map(r=>r.id).join(', '));
    console.error('Reviewed migration manifest: '+REVIEWED.join(', '));
   }
   if(issues.length){
    for(const issue of issues)console.error('Schoolday DB configuration: '+issue);
    throw Error('Migration approval blocked');
   }
  }
  stage='connect';
  pool=new pg.Pool({...config,max:1,query_timeout:35000,connectionTimeoutMillis:5000});
  db=await pool.connect();
  const identity=(await db.query('SELECT current_database() AS db,current_user AS role')).rows[0];
  if(identity.db!=='schoolday'||identity.role===ROLE)throw Error('Unexpected database identity');
  stage='lock';
  // Keep the same advisory key across backup and migration, but do not hold
  // an idle transaction while pg_dump/pg_restore runs against the server.
  if(apply&&!(await db.query('SELECT pg_try_advisory_lock(723914202) AS locked')).rows[0]?.locked)
   throw Error('Another database migration is active');
  const begin=async()=>{
   await db.query(apply?'BEGIN':'BEGIN READ ONLY');
   await db.query("SET LOCAL lock_timeout='5s'");
   await db.query("SET LOCAL statement_timeout='25s'");
   await db.query("SET LOCAL search_path=public,pg_catalog");
  };
  const approveOutsideTransaction=async(expectedPending)=>{
   stage='automatic-approval';
   await db.query('ROLLBACK');
   await automaticApproval(config,hash);
   await begin();
   const actual=pendingMigrations(rows,await ledger(db));
   if(JSON.stringify(actual.map(r=>r.id))!==JSON.stringify(expectedPending.map(r=>r.id)))
    throw Error('Migration ledger changed during backup');
  };
  await begin();
  stage='ledger';
  const pending=pendingMigrations(rows,await ledger(db));
  for(const r of rows)console.log('Schoolday DB '+r.id+': '+(pending.includes(r)?'PENDING':'APPLIED'));
  if(apply){
   if(pending.length)await approveOutsideTransaction(pending);
   if(pending.length)await db.query('CREATE TABLE IF NOT EXISTS public.schema_migrations(id text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
   stage='migration';
   for(const r of pending){
    active=r.id;
    await db.query(r.sql);
    await db.query('INSERT INTO public.schema_migrations(id,checksum) VALUES($1,$2)',[r.id,r.checksum]);
    console.log('Schoolday DB '+r.id+': staged');
   }
  }else if(pending.length){
   await db.query('ROLLBACK');
   console.log('SCHOOLDAY_CLOUD api readiness database-schema');
   return 1;
  }
  if(apply||mode==='permissions'||mode==='verify'){
   active='none';stage='permissions';
   // Avoid repeatedly writing GRANT statements when a scheduled check finds a healthy database.
   if(apply&&!pending.length){
    if(await permissions(db,false)){
     await approveOutsideTransaction([]);
     stage='permissions';if(await permissions(db,true))throw Error('Runtime grant verification failed');
    }
   }
   else if(await permissions(db,apply))throw Error('Runtime grant verification failed');
  }
  stage='commit';
  await db.query(apply?'COMMIT':'ROLLBACK');
  console.log(apply?'Schoolday DB: migrations and runtime grants committed atomically':'Schoolday DB: requested checks passed');
  return 0;
 }catch(e){
  if(db)await db.query('ROLLBACK').catch(()=>{});
  const code=safeCode(e);
  const fixedReasons=new Set(['Migration config must be owner-only','Dedicated SCHOOLDAY_MIGRATION_DATABASE_URL required','SCHOOLDAY_DB_AUTO_MIGRATE must be yes or no','Expected schoolday database and distinct administrator with verified TLS','Unexpected database identity','Another database migration is active','Clean synchronized main required','Source verification failed','CI query unavailable','Exact-main database CI has not passed','Backup directory must be owner-only','Backup command failed','Backup verification failed','Source changed during backup','Migration ledger changed during backup','Migration approval blocked','Runtime role missing or elevated','Runtime grant verification failed','Duplicate migration ledger','Duplicate migration sequence','Migration ledger has a gap']);
  if(fixedReasons.has(e?.message))console.error('Schoolday DB blocker: '+e.message);
  const mismatch=/^Migration ledger mismatch: (\d{3}-[a-z0-9-]+\.sql)$/.exec(e?.message||'');
  if(mismatch)active=mismatch[1];
  console.error('Schoolday DB failed: stage='+stage+' migration='+active+' SQLSTATE='+code);
  // Only fixed policy errors (no PostgreSQL messages or connection data).
  if(stage==='configuration')console.error('Check protected migration configuration and reviewed manifest.');
  if(stage==='automatic-approval')console.error('Automatic migration deferred: verify synchronized main, passing database CI, gh authentication, owner-only backup directory and compatible pg_dump/pg_restore.');
  if(code==='42501')console.error('Migration administrator must own or have the required rights on existing objects.');
  if(['55P03','57014','40P01'].includes(code))console.error('Database lock or statement timeout; inspect blockers before retrying.');
  console.error('SCHOOLDAY_CLOUD api readiness '+(code==='42501'||stage==='permissions'?'database-privilege':stage==='connect'?'database-connection':'database-schema'));
  return 1;
 }finally{if(db)db.release(true);await pool?.end().catch(()=>{})}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1])process.exitCode=await main();
