#!/usr/bin/env python3
"""Fail closed before publishing clients if the deployed API schema is not current."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys
import urllib.request
import urllib.error
import importlib.util
import time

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
TRANSIENT_HTTP = {408, 429, 500, 502, 503, 504}
def get_json(path):
    req = urllib.request.Request(API + path, headers={"Accept":"application/json", "Cache-Control":"no-cache"})
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=10) as r:
        return json.loads(r.read(65536))

def get_with_retry(path, attempts=3, sleep=time.sleep):
    """Retry transport failures only; never convert a failed check to PASS."""
    for attempt in range(attempts):
        try:
            return get_json(path)
        except urllib.error.HTTPError as exc:
            if exc.code not in TRANSIENT_HTTP or attempt + 1 >= attempts:
                raise
        except OSError:
            if attempt + 1 >= attempts:
                raise
        sleep(2 ** attempt)
    raise RuntimeError("unreachable retry state")
def diagnostics():
    """Only fixed status labels and validated manifest hashes; never log raw responses."""
    try:
        expected = expected_plan()
    except (OSError, ValueError):
        return {"manifest": "invalid"}
    out = {"expectedPlan": expected}
    for name, path in (("schema", "/health/schema"), ("community", "/health/community"),
                       ("readiness", "/health/ready"), ("auth", "/v1/auth/status")):
        try:
            data = get_with_retry(path)
            if not isinstance(data, dict):
                raise ValueError("invalid health response")
            if name == "schema":
                actual = data.get("schemaPlan")
                if isinstance(actual, str) and re.fullmatch(r"[a-f0-9]{64}", actual):
                    out["deployedPlan"] = actual
                out[name] = ("not-ready" if data.get("status") != "ready"
                             else "plan-mismatch" if actual != expected else "PASS")
            elif name == "community":
                out[name] = "PASS" if data.get("status") == "ready" and data.get("communityJoin") is True else "not-ready"
            elif name == "readiness":
                out[name] = "PASS" if data.get("status") == "ready" else "not-ready"
            else:
                out[name] = "PASS" if _auth.verify(data) else "not-ready"
        except urllib.error.HTTPError as exc:
            out[name] = "HTTP-" + str(exc.code)
        except (OSError, ValueError, TypeError, AttributeError):
            out[name] = "unavailable"
    return out

def verify():
    result = diagnostics()
    return all(result.get(name) == "PASS" for name in ("schema", "community", "readiness", "auth"))

def report(result):
    for key, value in result.items():
        print(f"Schoolday production {key}: {value}", flush=True)


def wait_for_gate(seconds=0, clock=time.monotonic, sleep=time.sleep, inspect=diagnostics):
    """Wait only for recoverable deployment lag; never accept an older plan."""
    deadline = clock() + seconds
    transient = {"plan-mismatch", "not-ready", "unavailable", "HTTP-408", "HTTP-429",
                 "HTTP-500", "HTTP-502", "HTTP-503", "HTTP-504"}
    while True:
        result = inspect()
        report(result)
        statuses = [result.get(name) for name in ("schema", "community", "readiness", "auth")]
        if all(value == "PASS" for value in statuses):
            return True
        remaining = deadline - clock()
        if remaining <= 0 or any(value != "PASS" and value not in transient for value in statuses):
            return False
        print("Schoolday production schema gate: WAITING for verified migration/API rollout", flush=True)
        sleep(min(30, remaining))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--wait-seconds", type=int, default=0)
    args = parser.parse_args()
    if not 0 <= args.wait_seconds <= 900:
        parser.error("wait-seconds must be between 0 and 900")
    ok = wait_for_gate(args.wait_seconds)
    print("Schoolday production schema gate: " + ("PASS" if ok else "BLOCKED; synchronize database and API first"), flush=True)
    sys.exit(0 if ok else 1)
