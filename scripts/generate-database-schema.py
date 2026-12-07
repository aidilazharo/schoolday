#!/usr/bin/env python3
"""Generate live local migration definitions. Never generate destructive SQL."""
import json
import sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
c=json.loads((root/'database/contracts/local-store.json').read_text())
steps=c['migrations']
assert [m['version'] for m in steps]==list(range(1,c['schemaVersion']+1))
for m in steps:
    assert all(s.upper().startswith(('CREATE TABLE IF NOT EXISTS ', 'CREATE INDEX IF NOT EXISTS ', 'ALTER TABLE ')) and ';' not in s and not any(x in s.upper() for x in ('DROP ', 'DELETE ', 'TRUNCATE ', 'RENAME ')) for s in m['sql'])
    assert all(set(s)=={'name','keyPath'} for s in m['stores'])
def quoted(s): return json.dumps(s,ensure_ascii=True)
def write(path,content):
    p=root/path
    if '--check' in sys.argv:
        if not p.exists() or p.read_text()!=content: raise SystemExit('Generated migration drift: '+path)
    else: p.write_text(content)
header='// Generated from database/contracts/local-store.json. Do not edit.\n'
swift=header+'enum LiveSchema {\n    static let version: Int32 = '+str(c['schemaVersion'])+'\n    static let migrations: [[String]] = [\n'+''.join('        ['+', '.join(map(quoted,m['sql']))+'],\n' for m in steps)+'    ]\n}\n'
kt=header+'package com.schoolday.app\ninternal object LiveSchema {\n    const val version = '+str(c['schemaVersion'])+'\n    val migrations = listOf(\n'+''.join('        listOf('+', '.join(map(quoted,m['sql']))+'),\n' for m in steps)+'    )\n}\n'
ts=header+'export const LIVE_SCHEMA_VERSION = '+str(c['schemaVersion'])+';\nexport const LIVE_MIGRATIONS = '+json.dumps([{'version':m['version'],'stores':m['stores']} for m in steps],separators=(',',':'))+';\n'
write('apps/ios/Schoolday/LiveSchema.swift',swift)
write('apps/android/app/src/main/java/com/schoolday/app/LiveSchema.kt',kt)
write('apps/web/src/liveSchema.ts',ts)
print('Local schema definitions verified/generated')
