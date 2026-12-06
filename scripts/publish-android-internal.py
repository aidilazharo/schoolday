#!/usr/bin/env python3
"""Upload a signed bundle to internal testing only. Never publish production."""
import json
import os
import sys
from google.auth.transport.requests import AuthorizedSession
from google.oauth2 import service_account

PACKAGE = "com.schoolday.aidilazhar"
BASE = f"https://androidpublisher.googleapis.com/androidpublisher/v3/applications/{PACKAGE}/edits"
UPLOAD = f"https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/{PACKAGE}/edits"
def main():
    bundle, version = sys.argv[1:]
    code = int(version)
    if not 0 < code <= 2100000000:
        raise ValueError("Invalid version code")
    credentials = service_account.Credentials.from_service_account_info(
        json.loads(os.environ["GOOGLE_PLAY_SERVICE_ACCOUNT_JSON"]),
        scopes=["https://www.googleapis.com/auth/androidpublisher"],
    )
    session = AuthorizedSession(credentials)
    def request(method, url, **kwargs):
        response = session.request(method, url, timeout=kwargs.pop("timeout", 60), **kwargs)
        if not response.ok:
            # Do not echo arbitrary responses, headers, or credential values.
            raise RuntimeError(f"Play API {method} returned HTTP {response.status_code}; inspect Play Console permissions, app setup, and version.")
        return response.json() if response.content else {}
    edit = request("POST", BASE, json={})["id"]
    committed = False
    try:
        path = f"{BASE}/{edit}"
        track = request("GET", f"{path}/tracks/internal")
        releases = track.get("releases", [])
        versions = [int(v) for release in releases for v in release.get("versionCodes", [])]
        if any(v > code for v in versions):
            print("Newer internal release exists; skipping stale build.")
            return
        if any(str(code) in release.get("versionCodes", []) and release.get("status") == "completed" for release in releases):
            print("Version already released internally.")
            return
        existing = request("GET", f"{path}/bundles").get("bundles", [])
        if not any(int(b["versionCode"]) == code for b in existing):
            with open(bundle, "rb") as data:
                result = request("POST", f"{UPLOAD}/{edit}/bundles", params={"uploadType": "media"}, headers={"Content-Type": "application/octet-stream"}, data=data, timeout=600)
            if int(result["versionCode"]) != code:
                raise RuntimeError("Uploaded version does not match expected version")
        request("PUT", f"{path}/tracks/internal", json={"track": "internal", "releases": [{"versionCodes": [str(code)], "status": "completed"}]})
        request("POST", f"{path}:validate")
        request("POST", f"{path}:commit")
        committed = True
        print(f"Internal testing release submitted: {code}")
    finally:
        if not committed:
            try:
                request("DELETE", f"{BASE}/{edit}")
            except Exception:
                print("Could not discard uncommitted edit", file=sys.stderr)

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # Avoid traceback or credential contents on malformed credentials.
        print(str(exc) if isinstance(exc, RuntimeError) else f"Publishing failed: {type(exc).__name__}", file=sys.stderr)
        sys.exit(1)
