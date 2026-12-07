import json
import sqlite3
from pathlib import Path
root=Path(__file__).resolve().parents[1]
contract=json.loads((root/'database/contracts/local-store.json').read_text())
for start in range(contract['schemaVersion']+1):
    db=sqlite3.connect(':memory:')
    try:
        for step in contract['migrations'][:start]:
            for sql in step['sql']: db.execute(sql)
        if start:
            db.execute("INSERT INTO local_metadata VALUES('preserve','yes')")
        for step in contract['migrations'][start:]:
            for sql in step['sql']: db.execute(sql)
        assert db.execute('PRAGMA integrity_check').fetchone()==('ok',)
        if start: assert db.execute("SELECT value FROM local_metadata WHERE key='preserve'").fetchone()==('yes',)
        assert db.execute("SELECT count(*) FROM public_content_cache").fetchone()==(0,)
    finally: db.close()
print('Local schema upgrade paths passed')
