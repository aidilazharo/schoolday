import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkRuntimePrivileges} from '../src/runtime-privileges.mjs';
test('preflight checks enabled room and message sequence grants by actual sequence',async()=>{
  const calls=[];
  const pool={async query(sql,args){calls.push({sql,args});return {rows:[sql.includes('to_regclass')?{installed:true}:{allowed:true}]}}};
  await checkRuntimePrivileges(pool,{registrationEnabled:true,messagingEnabled:true,institutionRoomsEnabled:true});
  assert.deepEqual(calls.filter(c=>c.sql.includes('pg_get_serial_sequence')).map(c=>c.args[0]),['messages','institution_room_messages']);
  assert.ok(calls.some(c=>c.args?.[0]==='startup_quiz_attempts'&&c.args[1]==='INSERT'));
  assert.ok(calls.every(c=>c.sql.startsWith('SELECT')));
});
test('preflight rejects missing identity sequence grants; disabled rooms are not checked',async()=>{
  const pool={async query(sql,args){return {rows:[sql.includes('to_regclass')?{installed:false}:{allowed:!sql.includes('pg_get_serial_sequence')}]}}};
  await checkRuntimePrivileges(pool,{registrationEnabled:false,messagingEnabled:false,institutionRoomsEnabled:false});
  await assert.rejects(checkRuntimePrivileges(pool,{institutionRoomsEnabled:true}),/sequence privilege/);
});
