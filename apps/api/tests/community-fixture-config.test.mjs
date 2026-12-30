import {test} from 'node:test';
import assert from 'node:assert/strict';
import {communityFixtureDatabaseConfig} from './community-fixture-config.mjs';
import {databaseConfig} from '../src/database.mjs';

test('community test scheduling allowance is finite and loopback-only',()=>{
 const env={DATABASE_URL:'postgresql://fixture:fixture@127.0.0.1:5432/schoolday?sslmode=disable',SCHOOLDAY_DB_LOCAL_TEST:'yes'};
 const normal=databaseConfig(env,{allowLocalTest:true}),fixture=communityFixtureDatabaseConfig(env);
 assert.equal(normal.query_timeout,3000);
 assert.equal(normal.connectionTimeoutMillis,3000);
 assert.deepEqual(fixture,{...normal,query_timeout:10000,connectionTimeoutMillis:10000});
 assert.throws(()=>communityFixtureDatabaseConfig({...env,SCHOOLDAY_DB_LOCAL_TEST:'no'}));
 assert.throws(()=>communityFixtureDatabaseConfig({...env,DATABASE_URL:'postgresql://fixture:fixture@example.invalid:5432/schoolday?sslmode=verify-full'}));
 const production=databaseConfig({DATABASE_URL:'postgresql://fixture:fixture@example.invalid:5432/schoolday?sslmode=verify-full'});
 assert.equal(production.query_timeout,3000);
 assert.equal(production.connectionTimeoutMillis,3000);
});
