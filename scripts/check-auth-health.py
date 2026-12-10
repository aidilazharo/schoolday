#!/usr/bin/env python3
"""Check public account readiness without generating OTPs or accessing secrets."""
import sys
from urllib.request import Request, build_opener, HTTPRedirectHandler
import json

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def verify(payload):
    health = payload.get("serviceHealth", {})
    return (payload.get("mode") == "production"
            and payload.get("capabilities", {}).get("accountAuthentication") is True
            and health.get("database") == "ready"
            and health.get("authentication") == "ready"
            and health.get("email") == "configured")

def main():
    try:
        req = Request("https://api.schoolday.my/v1/auth/status", headers={"Accept": "application/json"})
        with build_opener(NoRedirect()).open(req, timeout=10) as response:
            ok = verify(json.loads(response.read(65536)))
    except (OSError, ValueError, TypeError, AttributeError):
        ok = False
    print("Schoolday auth readiness: " + ("PASS (email configured; delivery unverified)" if ok else "BLOCKED; inspect API deployment and email configuration"))
    return 0 if ok else 1

if __name__ == "__main__":
    sys.exit(main())
