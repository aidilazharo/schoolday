#!/usr/bin/env python3
"""Fail closed before publishing clients if the deployed API schema is not current."""
import hashlib
import json
from pathlib import Path
import re
import sys
import urllib.request
import importlib.util

_auth_spec = importlib.util.spec_from_file_location("auth_health", Path(__file__).with_name("check-auth-health.py"))
_auth = importlib.util.module_from_spec(_auth_spec)
_auth_spec.loader.exec_module(_auth)

ROOT = Path(__file__).resolve().parents[1]
API = "https://api.schoolday.my"
def expected_plan():
    rows = sorted((ROOT / "apps/api/migrations").glob("*.sql"))
    if not rows or any(not re.fullmatch(r"\d{3}-[a-z0-9-]+\.sql", f.name) for f in rows):
        raise ValueError("invalid migration manifest")
    return hashlib.sha256("".join(f"{f.name}:{hashlib.sha256(f.read_bytes()).hexdigest()}\n" for f in rows).encode()).hexdigest()
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None
def get_json(path):
    req = urllib.request.Request(API + path, headers={"Accept":"application/json"})
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=10) as r:
        return json.loads(r.read(65536))
def verify():
    try:
        schema = get_json("/health/schema")
        community = get_json("/health/community")
        health = get_json("/health/ready")
        return (schema.get("status") == "ready" and schema.get("schemaPlan") == expected_plan()
                and community.get("status") == "ready" and community.get("communityJoin") is True
                and health.get("status") == "ready"
                and _auth.verify(get_json("/v1/auth/status")) )
    except (OSError, ValueError, TypeError, AttributeError):
        return False
if __name__ == "__main__":
    ok = verify()
    print("Schoolday production schema gate: " + ("PASS" if ok else "BLOCKED; synchronize database and API first"))
    sys.exit(0 if ok else 1)
