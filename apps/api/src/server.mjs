// Production Node runtime; capabilities remain independently gated.
import { createServer } from 'node:http';
import { createSecureContext } from 'node:tls';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { databaseConfig } from './database.mjs';
import {startPushWorker} from './push-worker.mjs';
import { createAccountRoutes } from './accounts.mjs';
import { bankVersion, practiceBank } from './quick-quiz.mjs';
import {levels,subjectBank} from './malaysia-quiz-bank.mjs';
import { loadDirectory } from './institution-directory.mjs';
import { contentSigningKey } from './content-key.mjs';
import { checkRuntimePrivileges } from './runtime-privileges.mjs';
import {initializeStorage,disabledStorage} from './storage.mjs';
import { createBrevoSender } from './brevo.mjs';
import { serviceConfig } from './service-config.mjs';
import { build } from '../scripts/build-content.mjs';
import {createSchemaHealth} from './schema-health.mjs';
import {createPaymentHealth} from './payment-health.mjs';
const { Pool } = pg;
const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const contentPath = /^\/v1\/(?:manifest(?:\.sig)?\.json|points\/(?:policy|versions\/v[1-9][0-9]*)\.json|quizzes\/[A-Z]{2}\/[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+\/[a-zA-Z0-9-]+\/v[1-9][0-9]*\.json)$/;

export { databaseConfig } from './database.mjs';

// A broken optional catalogue must not prevent account services from starting.
export function safeInstitutionDirectory(path=process.env.SCHOOLDAY_INSTITUTION_DIRECTORY_PATH,warn=console.warn){
  try{return loadDirectory(path)}
  catch{
    warn('Schoolday API warning [institution-directory]: optional snapshot unavailable or invalid; using featured institutions.');
    return loadDirectory('');
  }
}
export function createApi({ pool = null, signedContent = false, contentRoot = publicDir, accountRoutes = null, mode = 'infrastructure', registrationEnabled = false, registrationMode = 'allowlist', deviceLinkEnabled = false, origins = [], emailConfigured = null, messagingEnabled = false, institutionRoomsEnabled = false, institutionDirectory = safeInstitutionDirectory(), storage = disabledStorage, schemaHealthTimeoutMs = 4000, paymentEnv = process.env, paymentPreflight } = {}) {
  const allowedOrigins = new Set(origins);
  const schemaHealth=createSchemaHealth(pool,{timeoutMs:schemaHealthTimeoutMs});
  const paymentHealth=createPaymentHealth({pool,accountRoutes,env:paymentEnv,preflight:paymentPreflight});
  const registrationOpen = Boolean(accountRoutes && registrationEnabled);
  const capabilities = {publicQuizDownloads:signedContent,publicPointsPolicy:signedContent,walletSettlement:false,privateStorage:Boolean(accountRoutes&&storage.available),storageUploads:Boolean(accountRoutes&&storage.available&&storage.uploadsEnabled),institutionRooms:Boolean(accountRoutes && institutionRoomsEnabled),accountBoundGroupJoin:Boolean(accountRoutes && institutionRoomsEnabled),privateSync:Boolean(accountRoutes && messagingEnabled),accountAuthentication:Boolean(accountRoutes),accountRegistration:registrationOpen,...(accountRoutes&&deviceLinkEnabled===true?{deviceLink:true}:{}),...(accountRoutes?.passkeysAvailable===true?{passkeys:true}:{}),...(accountRoutes?.offlineRoomMetadataAvailable===true&&institutionRoomsEnabled===true?{offlineRoomMetadata:true}:{})};
  // Keep public diagnostics coarse; never expose credentials, errors or account records.
  let cachedHealth=null, healthAt=0, healthPending=null;
  async function serviceHealth(){
    if(cachedHealth&&Date.now()-healthAt<10000)return cachedHealth;
    if(healthPending)return healthPending;
    healthPending=(async()=>{
      let database=pool?'unavailable':'not_configured';
      if(pool)try{
        await pool.query('SELECT 1');
        if(accountRoutes)await pool.query('SELECT u.id FROM users u, sessions s, challenges c, limits l LIMIT 0');
        database='ready';
      }catch{}
      const authentication=!accountRoutes?'disabled':database==='ready'?'ready':'unavailable';
      const email=emailConfigured===true?'configured':emailConfigured===false?'not_configured':'unknown';
      cachedHealth={database,authentication,email};healthAt=Date.now();return cachedHealth;
    })();
    try{return await healthPending}finally{healthPending=null}
  }
  return createServer(async (req, res) => {
    const json = (status, value) => {
      res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(value));
    };
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (path==='/v1/payments/stripe/webhook' || path.startsWith('/v1/auth/') || path.startsWith('/v1/chat/') || path.startsWith('/v1/rooms/') || path.startsWith('/v1/storage/') || path==='/v1/quiz/quick-practice' || path==='/v1/quiz/subject-practice' || path==='/v1/institutions/MY') {
        const origin=req.headers.origin;
        if(origin){
          res.setHeader('Vary','Origin');
          if(!allowedOrigins.has(origin))return json(403,{error:'Origin not allowed'});
          res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Access-Control-Allow-Credentials','true');
          res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization, X-Schoolday-Client, X-Schoolday-Filename, X-Schoolday-Expected-Account');
          res.setHeader('Access-Control-Allow-Methods','GET, POST, DELETE, OPTIONS');
        }
        if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}
        if(path==='/v1/storage/status'){
          if(!['GET','HEAD'].includes(req.method))return json(405,{error:'method_not_allowed'});
          return json(200,{available:capabilities.privateStorage,uploadsEnabled:capabilities.storageUploads,reason:storage.reason,scanMode:storage.scanMode??null,scanPipelineReady:Boolean(capabilities.storageUploads&&storage.imageValidationReady),imageValidationReady:Boolean(capabilities.storageUploads&&storage.imageValidationReady),videoValidationReady:Boolean(capabilities.storageUploads&&storage.videoValidationReady),documentScanPipelineReady:false});
        }
        if(path==='/v1/institutions/MY'){
          if(!['GET','HEAD'].includes(req.method))return json(405,{error:'method_not_allowed'});
          const etag='"'+institutionDirectory.version+'"';
          res.setHeader('ETag',etag);
          if(req.headers['if-none-match']===etag){res.writeHead(304);return res.end()}
          // Query negotiation avoids requiring custom request headers on native and web clients.
          const known=new URL(req.url,'http://localhost').searchParams.get('version');
          if(known===institutionDirectory.version)return json(200,{unchanged:true,version:institutionDirectory.version});
          return json(200,institutionDirectory);
        }
        if(path==='/v1/quiz/subject-practice'){
          if(!['GET','HEAD'].includes(req.method))return json(405,{error:'method_not_allowed'});
          return json(200,{version:1,mode:'practice',rewardPoints:0,levels,questions:subjectBank});
        }
        if(path==='/v1/quiz/quick-practice'){
          if(!['GET','HEAD'].includes(req.method))return json(405,{error:'method_not_allowed'});
          return json(200,{bankVersion,mode:'practice',rewardPoints:0,questions:practiceBank});
        }
        if(path==='/v1/auth/status'){
          if(!['GET','HEAD'].includes(req.method))return json(405,{error:'method_not_allowed'});
          return json(200,{mode,capabilities:{...capabilities,walletSettlement:paymentHealth.snapshot()?.walletSettlement===true},registrationMode:registrationOpen?registrationMode:'closed',serviceHealth:await serviceHealth()});
        }
        if(!accountRoutes)return json(503,{error:'Account authentication is currently unavailable.'});
        return await accountRoutes(req,res,path);
      }
      if (!['GET','HEAD'].includes(req.method)) return json(405, {error:'method_not_allowed'});
      if (path === '/health' || path === '/v1/health' || path === '/') {
        return json(200, {status:'ok', apiVersion:1, mode, capabilities:{...capabilities,walletSettlement:paymentHealth.snapshot()?.walletSettlement===true}});
      }
      if (path === '/health/payments' || path === '/v1/health/payments') {
        const result=await paymentHealth();
        return json(200,result);
      }
      if (path === '/health/schema' || path === '/v1/health/schema') {
        const result=await schemaHealth();
        return json(result.status,result.body);
      }
      if (path === '/health/community') {
        if(!pool||!capabilities.institutionRooms)return json(503,{status:'not_ready',reason:'disabled'});
        try{
          const migration=await pool.query("SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE id='005-community-groups.sql') AS installed");
          if(!migration.rows[0]?.installed)return json(503,{status:'not_ready',reason:'migration'});
          const check=await pool.query(`SELECT
            has_table_privilege(current_user,'public.institutions','SELECT') AND has_table_privilege(current_user,'public.institutions','INSERT')
            AND has_table_privilege(current_user,'public.institution_rooms','SELECT') AND has_table_privilege(current_user,'public.institution_rooms','INSERT')
            AND has_table_privilege(current_user,'public.institution_room_members','SELECT') AND has_table_privilege(current_user,'public.institution_room_members','INSERT')
            AND has_table_privilege(current_user,'public.community_admin_votes','SELECT') AND has_table_privilege(current_user,'public.community_admin_votes','DELETE')
            AND has_table_privilege(current_user,'public.limits','INSERT') AND has_table_privilege(current_user,'public.limits','UPDATE') AS allowed`);
          if(!check.rows[0]?.allowed)return json(503,{status:'not_ready',reason:'permissions'});
          return json(200,{status:'ready',communityJoin:true,check:'read-only'});
        }catch(error){
          const reason=['42P01','42703'].includes(error?.code)?'migration':error?.code==='42501'?'permissions':'database';
          return json(503,{status:'not_ready',reason});
        }
      }
      if (path === '/health/ready') {
        if (!pool) return json(503, {status:'not_ready',database:'not_configured'});
        try {
          await pool.query('SELECT 1');
          if (accountRoutes) await pool.query('SELECT id FROM users LIMIT 0');
          return json(200, {status:'ready',database:'connected',mode});
        } catch {
          return json(503, {status:'not_ready',database:'unavailable'});
        }
      }
      if (contentPath.test(path)) {
        // Never publish development/unsigned point or quiz packages.
        if (!signedContent) return json(503, {error:'signed_content_not_configured'});
        let bytes;
        try { bytes = await readFile(join(contentRoot, path.slice(1))); }
        catch (error) { if (error.code === 'ENOENT') return json(404, {error:'not_found'}); throw error; }
        const immutable = /\/v[1-9][0-9]*\.json$/.test(path);
        res.writeHead(200, {'Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Access-Control-Allow-Origin':'*','Cache-Control':immutable?'public, max-age=31536000, immutable':'public, max-age=60, must-revalidate','Content-Length':bytes.length});
        return res.end(req.method === 'HEAD' ? undefined : bytes);
      }
      return json(404, {error:'not_found'});
    } catch {
      if (!res.headersSent) return json(500, {error:'internal_error'});
      res.destroy();
    }
  });
}

// Fixed diagnostic messages only: raw exceptions may contain runtime secrets.
export function startupDiagnostic(stage,error){
  const dbCodes={
    '28P01':'Database credentials rejected.',
    '28000':'Database authorization rejected.',
    '3D000':'Configured database does not exist.',
    '42P01':'Database schema missing; apply approved migrations.',
    '42501':'Database runtime role lacks required privileges.',
    'ENOTFOUND':'Database hostname could not be resolved.',
    'EAI_AGAIN':'Database DNS lookup temporarily failed.',
    'ECONNREFUSED':'Database connection refused.',
    'ETIMEDOUT':'Database connection timed out.',
    'ECONNRESET':'Database connection reset.',
    'SELF_SIGNED_CERT_IN_CHAIN':'Database CA trust validation failed.',
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE':'Database CA trust validation failed.',
    'UNABLE_TO_GET_ISSUER_CERT_LOCALLY':'Database CA trust validation failed.',
    'ERR_TLS_CERT_ALTNAME_INVALID':'Database TLS hostname mismatch.',
    'ERR_OSSL_PEM_NO_START_LINE':'Invalid database certificate PEM.',
    'CERT_HAS_EXPIRED':'Database certificate expired.'
  };
  if(stage==='database-schema'||stage==='database-connectivity'){
    if(error?.code==='SCHOOLDAY_ROOMS_MIGRATION_MISSING')return 'Apply 003-institution-rooms.sql before enabling institution rooms.';
    if(error?.code==='SCHOOLDAY_BASELINE_MISSING')return 'Baseline migration 001-baseline.sql has not been applied.';
    if(Object.hasOwn(dbCodes,error?.code))return dbCodes[error.code];
    return 'Check database connectivity, TLS CA, migration status and runtime role permissions.';
  }
  if(stage==='service-config'){
    const allowed=new Set([
      'Invalid SCHOOLDAY_ENV','Invalid SCHOOLDAY_AUTH_ENABLED','Invalid SCHOOLDAY_PILOT_ENABLED',
      'Invalid SCHOOLDAY_REGISTRATION_ENABLED','Invalid SCHOOLDAY_MESSAGING_ENABLED','Invalid SCHOOLDAY_INSTITUTION_ROOMS_ENABLED',
      'Invalid registration mode','Registration requires public or allowlist mode',
      'Invalid registration allowlist','Registration allowlist required','Invalid SCHOOLDAY_WEB_ORIGINS'
    ]);
    if(allowed.has(error?.message))return error.message+'.';
  }
  const hints={
    'service-config':'Check SCHOOLDAY_ENV, authentication/registration/messaging flags, registration mode and HTTPS web origins.',
    'database-config':'Check DATABASE_URL and supported sslmode option.',
    'database-required':'DATABASE_URL is required when authentication is enabled.',
    'database-ca':'DATABASE_CA_CERT must contain valid certificate PEM text.',
    'content-key':'CONTENT_SIGNING_KEY_PEM must contain a valid Ed25519 private key.',
    'content-build':'Signed content generation failed; check bundled content and writable output directory.',
    'auth-secret':'SCHOOLDAY_AUTH_SECRET must be exactly 64 hexadecimal characters.',
    'email-config':'Check BREVO_API_KEY, BREVO_SENDER_EMAIL, BREVO_REPLY_TO and BREVO_SENDER_NAME.',
    'account-routes':'Check account registration mode and allowlist configuration.',
    'institution-directory':'Institution directory initialization failed.',
    'storage-preflight':'Check migration 004, storage table grants and Spaces configuration/connectivity.',
    'database-privileges':'Check runtime table and identity-sequence grants using the approved database role.',
    'http-port':'PORT must be a valid TCP port.',
    'http-listen':'HTTP listener could not bind; check HOST, PORT and port availability.'
  };
  return Object.hasOwn(hints,stage)?hints[stage]:'Unexpected startup failure.';
}
async function main({checkOnly=false}={}) {
  let stage='service-config',pool=null,contentWorkspace=null,storage=disabledStorage;
  const cleanContent=async()=>{if(contentWorkspace)await rm(contentWorkspace,{recursive:true,force:true}).catch(()=>{});};
  try {
    const service=serviceConfig(process.env);
    stage='database-config';
    const config=databaseConfig(process.env);
    stage='database-required';
    if(service.authEnabled&&!config)throw Error('Database required');
    stage='database-ca';
    if(config?.ssl?.ca)createSecureContext({ca:config.ssl.ca});
    stage='database-config';
    pool=config?new Pool(config):null;
    pool?.on('error',()=>console.error('PostgreSQL idle connection error'));
    stage='content-key';
    const key=contentSigningKey(process.env.CONTENT_SIGNING_KEY_PEM);
    const signedContent=Boolean(key);
    stage='content-build';
    let contentRoot=publicDir;
    const manifestDeadline=process.env.SCHOOLDAY_MANIFEST_EXPIRES_AT_MS;
    if(manifestDeadline!==undefined&&!signedContent)throw Error("Manifest deadline requires signed content");
    if(signedContent){
      // App Platform's deployed source may be read-only. Sign only at runtime,
      // in a private temporary directory; no private key is written to disk.
      contentWorkspace=await mkdtemp(join(tmpdir(),'schoolday-content-'));
      contentRoot=join(contentWorkspace,'public');
      await build({manifestDeadline,output:contentRoot,privateKey:key.export({type:'pkcs8',format:'pem'}),production:true});
    }
    stage='institution-directory';
    const institutionDirectory=safeInstitutionDirectory();
    let accountRoutes=null;
    if(service.authEnabled){
      stage='auth-secret';
      if(!/^[0-9a-f]{64}$/i.test(process.env.SCHOOLDAY_AUTH_SECRET||''))throw Error('Invalid secret');
      stage='email-config';
      const sendCode=createBrevoSender(process.env);
      // Never auto-migrate at startup; probe with the actual runtime role.
      stage='database-connectivity';
      await pool.query('SELECT 1');
      stage='database-schema';
      const baseline=await pool.query('SELECT id FROM schema_migrations WHERE id = $1',['001-baseline.sql']);
      if(baseline.rowCount!==1)throw Object.assign(Error('Baseline missing'),{code:'SCHOOLDAY_BASELINE_MISSING'});
      await pool.query('SELECT u.id FROM users u, sessions s, challenges c, limits l LIMIT 0');
      if(service.messagingEnabled)await pool.query('SELECT c.id FROM conversations c, messages m LIMIT 0');
      if(service.institutionRoomsEnabled){
        const migration=await pool.query('SELECT id FROM schema_migrations WHERE id=$1',['003-institution-rooms.sql']);
        if(migration.rowCount!==1)throw Object.assign(Error('Institution migration missing'),{code:'SCHOOLDAY_ROOMS_MIGRATION_MISSING'});
        await pool.query('SELECT i.id FROM institutions i,institution_rooms r,institution_room_members m,institution_room_messages x LIMIT 0');
      }
      storage=await initializeStorage({env:process.env,pool,authEnabled:service.authEnabled});
      if(checkOnly&&process.env.SCHOOLDAY_STORAGE_ENABLED==='true'&&!storage.available){
        stage='storage-preflight';throw Error('Storage unavailable');
      }
      stage='account-routes';
      accountRoutes=createAccountRoutes({pool,secret:process.env.SCHOOLDAY_AUTH_SECRET,
        allowedEmails:service.registrationEmails,registrationEnabled:service.registrationEnabled,registrationMode:service.registrationMode,restrictLogin:service.restrictLogin,
        messagingEnabled:service.messagingEnabled,institutionRoomsEnabled:service.institutionRoomsEnabled,directory:institutionDirectory,origins:service.origins,sendCode,storage,ownerExportEnabled:process.env.SCHOOLDAY_OWNER_EXPORT_ENABLED==='true',profileCopyEnabled:process.env.SCHOOLDAY_PRIVACY_PROFILE_COPY_ENABLED==='true',supportDiagnosticsEnabled:process.env.SCHOOLDAY_SUPPORT_DIAGNOSTICS_ENABLED==='true',classNoticeEnabled:process.env.SCHOOLDAY_CLASS_NOTICE_ENABLED==='true',worldCutover:process.env.SCHOOLDAY_WORLD_CUTOVER==='true',offlineRoomMetadataEnabled:process.env.SCHOOLDAY_OFFLINE_ROOM_METADATA_ENABLED==='true'});
    }else if(checkOnly&&pool){
      stage='database-connectivity';await pool.query('SELECT 1');
    }
    // Explicit operator preflight checks write permissions without mutations.
    // Normal startup keeps the existing schema/connection gates unchanged.
    if(checkOnly&&service.authEnabled){
      stage='database-privileges';
      await checkRuntimePrivileges(pool,service);
    }
    stage='http-port';
    const port=Number(process.env.PORT||8080);
    if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid port');
    if(checkOnly){
      await pool?.end();
      storage.spaces?.close();
      await cleanContent();
      console.log('Schoolday API runtime configuration checks passed; no listener started. Configured database grants checked; email delivery not tested.');
      return;
    }
    stage='http-listen';
    const server=createApi({pool,signedContent,contentRoot,institutionDirectory,accountRoutes,storage,mode:service.mode,registrationEnabled:service.registrationEnabled,registrationMode:service.registrationMode,origins:service.origins,emailConfigured:Boolean(accountRoutes),messagingEnabled:service.messagingEnabled,institutionRoomsEnabled:service.institutionRoomsEnabled});
    server.requestTimeout=15000;server.headersTimeout=10000;
    stage='http-listen';
    await new Promise((resolve,reject)=>{
      server.once('error',reject);
      server.listen(port,process.env.HOST||'0.0.0.0',()=>{server.removeListener('error',reject);resolve()});
    });
    const stopPush=startPushWorker(pool);
    console.log('Schoolday API '+service.mode+' listening on port '+port);
    for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{
      stopPush();
      const timeout=setTimeout(()=>process.exit(1),10000);timeout.unref();
      server.close(async()=>{await pool?.end();storage.spaces?.close();await cleanContent();process.exit(0)});
      server.closeIdleConnections();
    });
  }catch(error){
    console.error('Schoolday API startup failed ['+stage+']: '+startupDiagnostic(stage,error));
    await pool?.end().catch(()=>{});
    storage.spaces?.close();
    await cleanContent();
    process.exitCode=1;
  }
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1])await main({checkOnly:process.argv.includes('--check-config')});
