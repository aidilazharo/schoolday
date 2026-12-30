import {databaseConfig} from '../src/database.mjs';

// This suite checks account and community authorization semantics, not the
// production database latency SLA. Hosted CI runners sometimes pause for
// several seconds while provisioning the disposable PostgreSQL service.
// Give only this verified loopback fixture a finite scheduling allowance.
export function communityFixtureDatabaseConfig(env){
 const config=databaseConfig(env,{allowLocalTest:true});
 if(env.SCHOOLDAY_DB_LOCAL_TEST!=='yes'||!config||config.ssl!==false||!['localhost','127.0.0.1'].includes(config.host)){
  throw new Error('Community fixture requires disposable loopback PostgreSQL');
 }
 return {...config,connectionTimeoutMillis:10000,query_timeout:10000};
}
