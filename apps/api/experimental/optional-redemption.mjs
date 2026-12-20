// Disposable local PostgreSQL design proof only. Not an API, wallet or
// entitlement. Keep this out of application imports and release workflows.
import {readFileSync} from 'node:fs';
import {databaseConfig} from '../src/database.mjs';

const fixtureDatabase='schoolday_optional_redemption_fixture';
const actors=new Set(['fixture-adult','fixture-free-adult','fixture-minor']);
const presets=new Set(['blue','violet','teal']);
const requestKey=/^fixture-[a-z0-9-]{1,48}$/;
const loopback=new Set(['127.0.0.1','localhost']);
const initial='avatar_initial',change='avatar_change';

function plannedPoints(){
 const catalog=JSON.parse(readFileSync(new URL('../../messaging/points-catalog.json',import.meta.url),'utf8'));
 function action(id){
  const matches=catalog.actions.filter(x=>x.id===id);
  if(matches.length!==1||matches[0].status!=='planned')throw Error('Fixture catalog action unavailable');
  return matches[0].points;
 }
 const starter=action(initial),optional=action(change);
 if(starter!==0||!Number.isSafeInteger(optional)||optional<=0||optional>2147483647)throw Error('Invalid fixture catalog costs');
 return {[initial]:starter,[change]:optional};
}

async function assertFixtureClient(client){
 const config=databaseConfig(process.env,{allowLocalTest:true});
 const connection=client?.connectionParameters;
 if(process.env.SCHOOLDAY_DB_LOCAL_TEST!=='yes'||config?.ssl!==false||config.database!==fixtureDatabase||
    !loopback.has(config.host)||connection?.host!==config.host||Number(connection.port)!==config.port||
    connection.database!==fixtureDatabase||connection.ssl!==false){
  throw Error('An opted-in disposable local PostgreSQL client is required');
 }
 const {rows:[server]}=await client.query(`SELECT current_database() AS database,
  host(inet_server_addr()) AS address,inet_server_port() AS port,
  transaction_timestamp()=statement_timestamp() AS idle`);
 if(server?.database!==fixtureDatabase||server.address!=='127.0.0.1'||server.port!==config.port||server.idle!==true){
  throw Error('An idle disposable local PostgreSQL client is required');
 }
}

async function transaction(client,action){
 await client.query('BEGIN');
 try{
  const result=await action();
  await client.query('COMMIT');
  return result;
 }catch(error){
  await client.query('ROLLBACK');
  throw error;
 }
}

// Reserve a dedicated connected client for this fixture's lifetime; release
// it by closing the connection so PostgreSQL drops its temporary data.
export async function createOptionalRedemptionFixture(client){
 await assertFixtureClient(client);
 const costs=plannedPoints();
 await transaction(client,async()=>{
  await client.query(`CREATE TEMP TABLE pg_temp.sd_fixture_avatar_actor(
   id text PRIMARY KEY,adult boolean NOT NULL,balance integer NOT NULL CHECK(balance>=0),avatar text
  );
  CREATE TEMP TABLE pg_temp.sd_fixture_avatar_fulfillment(
   actor_id text NOT NULL REFERENCES pg_temp.sd_fixture_avatar_actor(id),request_id text NOT NULL,
   action text NOT NULL,preset text NOT NULL,points integer NOT NULL CHECK(points>=0),
   PRIMARY KEY(actor_id,request_id)
  );
  CREATE TEMP TABLE pg_temp.sd_fixture_avatar_ledger(
   actor_id text NOT NULL REFERENCES pg_temp.sd_fixture_avatar_actor(id),request_id text NOT NULL,
   delta integer NOT NULL CHECK(delta<0),PRIMARY KEY(actor_id,request_id)
  )`);
  await client.query(`INSERT INTO pg_temp.sd_fixture_avatar_actor(id,adult,balance) VALUES
   ('fixture-adult',true,$1),('fixture-free-adult',true,0),('fixture-minor',false,$1)`,[costs[change]]);
 });

 // Keep operations on this one temporary-schema connection serialized,
 // including simultaneous retries and snapshots from a fixture.
 let tail=Promise.resolve();
 function serialize(operation){
  const pending=tail.then(operation);
  tail=pending.catch(()=>{});
  return pending;
 }

 function redeem({actorId,requestId,action,preset},{failFulfillment=false}={}){
  if(!actors.has(actorId)||typeof requestId!=='string'||!requestKey.test(requestId)||
     typeof action!=='string'||!Object.hasOwn(costs,action)||!presets.has(preset)||typeof failFulfillment!=='boolean'){
   return Promise.reject(Error('Invalid fixture redemption request'));
  }
  return serialize(()=>transaction(client,async()=>{
   const {rows:[actor]}=await client.query(`SELECT adult,balance,avatar
    FROM pg_temp.sd_fixture_avatar_actor WHERE id=$1 FOR UPDATE`,[actorId]);
   if(!actor)throw Error('Unknown fixture actor');
   const {rows:[prior]}=await client.query(`SELECT action,preset,points
    FROM pg_temp.sd_fixture_avatar_fulfillment WHERE actor_id=$1 AND request_id=$2`,[actorId,requestId]);
   if(prior){
    if(prior.action!==action||prior.preset!==preset)throw Error('Redemption request conflict');
    return {status:'replayed',points:prior.points,preset:prior.preset};
   }

   const points=costs[action];
   if(action===initial&&actor.avatar!==null)throw Error('Starter avatar already selected');
   if(action===change){
    if(!actor.adult)throw Error('Optional redemption requires an adult fixture');
    if(actor.avatar===null)throw Error('Select the free starter avatar first');
    if(actor.avatar===preset)throw Error('Avatar already selected');
    if(actor.balance<points)throw Error('Insufficient fixture points');
    await client.query('UPDATE pg_temp.sd_fixture_avatar_actor SET balance=balance-$2 WHERE id=$1',[actorId,points]);
    await client.query('INSERT INTO pg_temp.sd_fixture_avatar_ledger VALUES($1,$2,$3)',[actorId,requestId,-points]);
   }
   await client.query('UPDATE pg_temp.sd_fixture_avatar_actor SET avatar=$2 WHERE id=$1',[actorId,preset]);
   await client.query('INSERT INTO pg_temp.sd_fixture_avatar_fulfillment VALUES($1,$2,$3,$4,$5)',
    [actorId,requestId,action,preset,points]);
   if(failFulfillment)throw Error('Injected fixture fulfillment failure');
   return {status:'fulfilled',points,preset};
  }));
 }

 function snapshot(actorId){
  if(!actors.has(actorId))return Promise.reject(Error('Unknown fixture actor'));
  return serialize(async()=>{
   const {rows:[state]}=await client.query(`SELECT a.balance,a.avatar,
    (SELECT count(*)::int FROM pg_temp.sd_fixture_avatar_fulfillment f WHERE f.actor_id=a.id) AS fulfillments,
    (SELECT count(*)::int FROM pg_temp.sd_fixture_avatar_ledger l WHERE l.actor_id=a.id) AS "ledgerEntries"
    FROM pg_temp.sd_fixture_avatar_actor a WHERE a.id=$1`,[actorId]);
   if(!state)throw Error('Unknown fixture actor');
   return state;
  });
 }

 return {redeem,snapshot};
}
