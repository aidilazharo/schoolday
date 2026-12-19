// Disposable decision design proof. No fulfillment, wallet, account or API wiring.
import {databaseConfig} from '../src/database.mjs';

const fixtureDatabase='schoolday_optional_redemption_fixture';
const child='fixture-minor',guardian='fixture-guardian';
const adults=new Set([guardian,'fixture-other-adult']);
const presets=new Set(['blue','violet','teal']);
const requestKey=/^fixture-[a-z0-9-]{1,48}$/;

async function assertFixtureClient(client){
 const config=databaseConfig(process.env,{allowLocalTest:true});
 const connection=client?.connectionParameters;
 if(process.env.SCHOOLDAY_DB_LOCAL_TEST!=='yes'||config?.ssl!==false||config.database!==fixtureDatabase||
    !['127.0.0.1','localhost'].includes(config.host)||connection?.host!==config.host||
    Number(connection.port)!==config.port||connection.database!==fixtureDatabase||connection.ssl!==false){
  throw Error('An opted-in disposable local PostgreSQL client is required');
 }
 const {rows:[server]}=await client.query(`SELECT current_database() AS database,
  host(inet_server_addr()) AS address,inet_server_port() AS port,
  transaction_timestamp()=statement_timestamp() AS idle`);
 if(server?.database!==fixtureDatabase||server.address!=='127.0.0.1'||server.port!==config.port||server.idle!==true){
  throw Error('An idle disposable local PostgreSQL client is required');
 }
}

async function transaction(client,work){
 await client.query('BEGIN');
 try{
  const result=await work();
  await client.query('COMMIT');
  return result;
 }catch(error){
  await client.query('ROLLBACK');
  throw error;
 }
}

function validRequest(childId,requestId){
 return childId===child&&typeof requestId==='string'&&requestKey.test(requestId);
}

function invalidRequest(){
 return Promise.reject(Error('Invalid guardian fixture request'));
}

// Use one dedicated connection, with no concurrent transaction outside this fixture.
export async function createOptionalGuardianDecisionFixture(client){
 await assertFixtureClient(client);
 await transaction(client,async()=>{
  await client.query(`CREATE TEMP TABLE pg_temp.sd_fixture_guardian_link(
   guardian_id text NOT NULL, child_id text NOT NULL, active boolean NOT NULL,
   PRIMARY KEY(guardian_id,child_id)
  );
  CREATE TEMP TABLE pg_temp.sd_fixture_guardian_request(
   child_id text NOT NULL,request_id text NOT NULL,preset text NOT NULL,
   status text NOT NULL CHECK(status IN ('pending','approved','declined','withdrawn')),
   PRIMARY KEY(child_id,request_id)
  );
  CREATE TEMP TABLE pg_temp.sd_fixture_guardian_audit(
   child_id text NOT NULL,event text NOT NULL CHECK(event IN ('request','decision','withdraw','revoke'))
  )`);
  await client.query('INSERT INTO pg_temp.sd_fixture_guardian_link VALUES($1,$2,true)',[guardian,child]);
 });

 let tail=Promise.resolve();
 function serialize(work){
  const result=tail.then(work);
  tail=result.catch(()=>{});
  return result;
 }
 const write=work=>serialize(()=>transaction(client,work));
 const queryOne=async(sql,args)=>(await client.query(sql,args)).rows[0];
 const audit=(childId,event)=>client.query('INSERT INTO pg_temp.sd_fixture_guardian_audit VALUES($1,$2)',[childId,event]);
 const requestRow=(childId,requestId)=>queryOne(
  'SELECT preset,status FROM pg_temp.sd_fixture_guardian_request WHERE child_id=$1 AND request_id=$2 FOR UPDATE',
  [childId,requestId]);
 const guardianRow=(guardianId,childId)=>queryOne(
  'SELECT active FROM pg_temp.sd_fixture_guardian_link WHERE guardian_id=$1 AND child_id=$2 FOR UPDATE',
  [guardianId,childId]);
 const update=(childId,requestId,status)=>client.query(
  'UPDATE pg_temp.sd_fixture_guardian_request SET status=$3 WHERE child_id=$1 AND request_id=$2',
  [childId,requestId,status]);

 function request({childId,requestId,preset}){
  if(!validRequest(childId,requestId)||!presets.has(preset))return invalidRequest();
  return write(async()=>{
   const previous=await requestRow(childId,requestId);
   if(previous){
    if(previous.preset!==preset)throw Error('Guardian request conflict');
    return {status:previous.status};
   }
   await client.query(`INSERT INTO pg_temp.sd_fixture_guardian_request VALUES($1,$2,$3,'pending')`,[childId,requestId,preset]);
   await audit(childId,'request');
   return {status:'pending'};
  });
 }

 function decide({guardianId,childId,requestId,decision}){
  if(!validRequest(childId,requestId)||!adults.has(guardianId)||!['approve','decline'].includes(decision))return invalidRequest();
  return write(async()=>{
   // Eligibility is checked before replay: a historic decision is not authority.
   if(!(await guardianRow(guardianId,childId))?.active)throw Error('Guardian relationship unavailable');
   const previous=await requestRow(childId,requestId);
   if(!previous)throw Error('Guardian request unavailable');
   const status=decision==='approve'?'approved':'declined';
   if(previous.status===status)return {status};
   if(previous.status!=='pending')throw Error('Guardian decision conflict');
   await update(childId,requestId,status);
   await audit(childId,'decision');
   return {status};
  });
 }

 function withdraw({childId,requestId}){
  if(!validRequest(childId,requestId))return invalidRequest();
  return write(async()=>{
   const previous=await requestRow(childId,requestId);
   if(!previous)throw Error('Guardian request unavailable');
   if(previous.status==='withdrawn')return {status:'withdrawn'};
   if(previous.status!=='pending')throw Error('Guardian decision conflict');
   await update(childId,requestId,'withdrawn');
   await audit(childId,'withdraw');
   return {status:'withdrawn'};
  });
 }

 function revokeGuardian({guardianId,childId}){
  if(childId!==child||!adults.has(guardianId))return invalidRequest();
  return write(async()=>{
   const relationship=await guardianRow(guardianId,childId);
   if(!relationship)throw Error('Guardian relationship unavailable');
   if(relationship.active){
    await client.query('UPDATE pg_temp.sd_fixture_guardian_link SET active=false WHERE guardian_id=$1 AND child_id=$2',[guardianId,childId]);
    await audit(childId,'revoke');
   }
   return {status:'revoked'};
  });
 }

 function snapshot(childId){
  if(childId!==child)return invalidRequest();
  return write(async()=>{
   const link=await guardianRow(guardian,childId);
   const {rows:requests}=await client.query(`SELECT request_id AS "requestId",preset,status
    FROM pg_temp.sd_fixture_guardian_request WHERE child_id=$1 ORDER BY request_id`,[childId]);
   const count=await queryOne('SELECT count(*)::int AS count FROM pg_temp.sd_fixture_guardian_audit WHERE child_id=$1',[childId]);
   return {guardianActive:link.active,requests,auditCount:count.count};
  });
 }
 return {request,decide,withdraw,revokeGuardian,snapshot};
}
