#!/usr/bin/env python3
"""Schoolday beta distribution only. No production release endpoints."""
import argparse
import json
import os
import re
import sys
import time
from urllib.parse import quote, urlparse

PACKAGE = "com.schoolday.aidilazhar"
APP = "6842745633"
PLAY = f"https://androidpublisher.googleapis.com/androidpublisher/v3/applications/{PACKAGE}/edits"
APPLE = "https://api.appstoreconnect.apple.com"
READY = {"READY_FOR_BETA_TESTING", "IN_BETA_TESTING"}


class Blocked(RuntimeError):
    pass


def flag(name):
    return os.getenv(name) == "true"


def identifier(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_.-]{1,150}", value):
        raise Blocked("Invalid resource identifier")
    return quote(value, safe="")


def call(session, method, url, **kwargs):
    response = session.request(method, url, timeout=45, allow_redirects=False, **kwargs)
    if not 200 <= response.status_code < 300:
        raise Blocked(f"Store API {method} HTTP {response.status_code}; check permissions or console eligibility")
    return response.json() if response.content else {}


def codes(track):
    return {int(v) for release in track.get("releases", []) for v in release.get("versionCodes", [])}


def completed(track, code):
    return any(r.get("status") == "completed" and code in {int(v) for v in r.get("versionCodes", [])}
               for r in track.get("releases", []))


def promote_payload(source, target, code, track):
    if track not in {"alpha", "beta"}:
        raise Blocked("Only default closed and open tracks are supported")
    if not completed(source, code) or max(codes(source), default=0) != code:
        raise Blocked("Approved version must be the latest completed source-track release")
    if any(v > code for v in codes(target)):
        raise Blocked("Target has a newer release")
    if completed(target, code):
        return None
    if any(r.get("status") != "completed" for r in target.get("releases", [])):
        raise Blocked("Target contains a draft or staged release; reconcile manually")
    release = next(r for r in source["releases"] if r["status"] == "completed" and str(code) in [str(v) for v in r["versionCodes"]])
    payload = {"versionCodes": [str(code)], "status": "completed"}
    for key in ("name", "releaseNotes"):
        if key in release:
            payload[key] = release[key]
    return {"track": track, "releases": [payload]}


def google_manage(session, apply):
    edit = identifier(call(session, "POST", PLAY, json={})["id"])
    path = PLAY + "/" + edit
    committed = False
    try:
        tracks = {t["track"]: t for t in call(session, "GET", path + "/tracks").get("tracks", [])}
        for name in ("internal", "alpha", "beta"):
            t = tracks.get(name, {})
            print(f"Google {name}: {sorted(codes(t))}; statuses: {[r.get('status') for r in t.get('releases', [])]}")
        if not apply:
            return
        changed = False
        raw = os.getenv("SCHOOLDAY_ANDROID_APPROVED_VERSION_CODE", "")
        if not raw.isdecimal() or not 0 < int(raw) <= 2100000000:
            raise Blocked("Set an explicitly approved Android version code")
        code = int(raw)
        closed = flag("GOOGLE_PLAY_CLOSED_ENABLED")
        opened = flag("GOOGLE_PLAY_OPEN_ENABLED")
        if not closed and not opened:
            raise Blocked("No Android promotion enabled")
        targets = [("alpha", "internal")] if closed else []
        if opened:
            targets.append(("beta", "alpha"))
        # Open promotion requires a completed closed release that already existed
        # before this edit, never a closed release created in the same run.
        for target, source in targets:
            if target not in tracks or source not in tracks:
                raise Blocked("Configure the required testing track in Play Console first")
            payload = promote_payload(tracks[source], tracks[target], code, target)
            if payload:
                call(session, "PUT", path + "/tracks/" + target, json=payload)
                changed = True
        # Google supports Google Groups, not Play Console email lists.
        groups = json.loads(os.getenv("SCHOOLDAY_GOOGLE_TESTER_GROUPS_JSON") or "{}")
        if not isinstance(groups, dict) or set(groups) - {"internal", "alpha"}:
            raise Blocked("Tester groups must be a JSON object for internal/alpha")
        for track, wanted in groups.items():
            if track not in tracks or not isinstance(wanted, list) or any(
                not isinstance(x, str) or not re.fullmatch(r"[^@\s]+@[^@\s]+", x) for x in wanted):
                raise Blocked("Invalid tester group configuration")
            current = call(session, "GET", path + "/testers/" + track).get("googleGroups", [])
            merged = sorted(set(current) | set(wanted))
            if merged != sorted(set(current)):
                call(session, "PUT", path + "/testers/" + track, json={"googleGroups": merged})
                changed = True
        if changed:
            call(session, "POST", path + ":validate")
            # Review submission is explicitly opted in. Never writes production track.
            call(session, "POST", path + ":commit", params={
                "changesNotSentForReview": "false" if flag("SCHOOLDAY_AUTO_BETA_REVIEW") else "true"})
            committed = True
            print("Google testing edit committed; console review/eligibility may still be pending")
        else:
            print("Google testing already matches requested state")
    finally:
        if not committed:
            try:
                call(session, "DELETE", path)
            except Exception:
                print("WARNING: unable to discard Google edit", file=sys.stderr)


def apple_pages(session, path, params=None):
    url = APPLE + path
    for _ in range(100):
        parsed = urlparse(url)
        if parsed.scheme != "https" or parsed.netloc != "api.appstoreconnect.apple.com":
            raise Blocked("Unexpected Apple pagination host")
        page = call(session, "GET", url, params=params)
        yield from page.get("data", [])
        url = page.get("links", {}).get("next")
        params = None
        if not url:
            return
    raise Blocked("Apple pagination limit exceeded")


def relation(kind, ident):
    return {"type": kind, "id": identifier(ident)}


def apple_group(session, groups, name, internal):
    found = [g for g in groups if g["attributes"].get("name") == name]
    if len(found) != 1 or found[0]["attributes"].get("isInternalGroup") is not internal:
        raise Blocked("Create the named internal/external TestFlight group in App Store Connect first")
    return found[0]


def apple_attach(session, group, build):
    gid = identifier(group["id"])
    if group["attributes"].get("hasAccessToAllBuilds"):
        return
    path = f"/v1/betaGroups/{gid}/builds"
    if not any(b["id"] == build for b in apple_pages(session, path)):
        call(session, "POST", APPLE + f"/v1/betaGroups/{gid}/relationships/builds",
             json={"data": [relation("builds", build)]})


def apple_testers(session, group, key):
    wanted = json.loads(os.getenv(key) or "[]")
    if not isinstance(wanted, list):
        raise Blocked("Tester IDs must be a JSON array")
    wanted = {identifier(i) for i in wanted}
    if not wanted:
        return
    # Only existing app testers can be attached; no new account invitations.
    existing = {identifier(t["id"]) for t in apple_pages(session, f"/v1/apps/{APP}/betaTesters")}
    if not wanted <= existing:
        raise Blocked("Unknown app beta tester ID; invite eligible users in App Store Connect")
    gid = identifier(group["id"])
    current = {t["id"] for t in apple_pages(session, f"/v1/betaGroups/{gid}/betaTesters")}
    missing = wanted - current
    if missing:
        call(session, "POST", APPLE + f"/v1/betaGroups/{gid}/relationships/betaTesters",
             json={"data": [relation("betaTesters", i) for i in sorted(missing)]})


def apple_manage(session, apply):
    app = call(session, "GET", APPLE + f"/v1/apps/{APP}")["data"]
    if app["attributes"]["bundleId"] != PACKAGE:
        raise Blocked("Unexpected Apple app identity")
    groups = list(apple_pages(session, f"/v1/apps/{APP}/betaGroups"))
    for group in groups:
        a = group["attributes"]
        count = sum(1 for _ in apple_pages(session, f"/v1/betaGroups/{identifier(group['id'])}/betaTesters", {"limit": 200}))
        print(f"TestFlight {'internal' if a.get('isInternalGroup') else 'external'} group: {count} testers; public link enabled={a.get('publicLinkEnabled') is True}")
    builds = list(apple_pages(session, "/v1/builds", {"filter[app]": APP, "sort": "-uploadedDate", "limit": 20}))
    for b in builds[:5]:
        a = b["attributes"]
        print(f"TestFlight build {a.get('version')}: {a.get('processingState')}; expired={a.get('expired')}")
        if a.get("processingState") == "VALID" and a.get("expired") is False:
            bid = identifier(b["id"])
            linkage = call(session, "GET", APPLE + f"/v1/builds/{bid}/relationships/buildBetaDetail").get("data")
            if linkage:
                detail = call(session, "GET", APPLE + f"/v1/buildBetaDetails/{identifier(linkage['id'])}")["data"]["attributes"]
                print(f"  internal={detail.get('internalBuildState')}; external={detail.get('externalBuildState')}")
    if not apply:
        return
    version = os.getenv("SCHOOLDAY_IOS_APPROVED_BUILD_NUMBER", "")
    if not re.fullmatch(r"[0-9]+(?:\.[0-9]+){0,2}", version):
        raise Blocked("Set an explicitly approved iOS build number")
    found = [b for b in builds if b["attributes"].get("version") == version and
             b["attributes"].get("processingState") == "VALID" and b["attributes"].get("expired") is False]
    if len(found) != 1:
        raise Blocked("Approved build missing, ambiguous, processing, or expired")
    build = identifier(found[0]["id"])
    link = call(session, "GET", APPLE + f"/v1/builds/{build}/relationships/buildBetaDetail")["data"]
    detail_id = identifier(link["id"])
    detail = call(session, "GET", APPLE + f"/v1/buildBetaDetails/{detail_id}")["data"]["attributes"]
    internal = detail.get("internalBuildState")
    external = detail.get("externalBuildState")
    print(f"Approved build: internal={internal}; external={external}")
    if internal not in READY:
        raise Blocked("Internal build not ready; inspect processing/export compliance")
    if flag("IOS_TESTFLIGHT_ENABLED"):
        group = apple_group(session, groups, os.getenv("SCHOOLDAY_IOS_INTERNAL_GROUP") or "Schoolday Internal", True)
        apple_attach(session, group, build)
        apple_testers(session, group, "SCHOOLDAY_IOS_INTERNAL_TESTER_IDS_JSON")
    if not flag("IOS_EXTERNAL_TESTFLIGHT_ENABLED"):
        return
    if found[0]["attributes"].get("buildAudienceType") == "INTERNAL_ONLY":
        raise Blocked("Internal-only build cannot be distributed externally")
    group = apple_group(session, groups, os.getenv("SCHOOLDAY_IOS_EXTERNAL_GROUP") or "Schoolday Public Beta", False)
    if external == "READY_FOR_BETA_SUBMISSION":
        if flag("SCHOOLDAY_AUTO_BETA_REVIEW"):
            apple_attach(session, group, build)
            reviews = list(apple_pages(session, "/v1/betaAppReviewSubmissions", {"filter[build]": build}))
            if not reviews:
                call(session, "POST", APPLE + "/v1/betaAppReviewSubmissions", json={"data": {
                    "type": "betaAppReviewSubmissions", "relationships": {"build": {"data": relation("builds", build)}}}})
                print("Beta review submitted; awaiting Apple")
            else:
                print("Beta review already exists; inspect its status in App Store Connect")
        else:
            print("Beta review requires manual submission or explicit opt-in")
        return
    if external in {"WAITING_FOR_BETA_REVIEW", "IN_BETA_REVIEW"}:
        print("Apple beta review pending")
        return
    if external not in READY:
        raise Blocked("External build not ready; inspect beta review or export compliance")
    apple_attach(session, group, build)
    apple_testers(session, group, "SCHOOLDAY_IOS_EXTERNAL_TESTER_IDS_JSON")
    if flag("IOS_TESTFLIGHT_PUBLIC_LINK_ENABLED"):
        limit = int(os.getenv("SCHOOLDAY_IOS_PUBLIC_TESTER_LIMIT") or "100")
        if not 1 <= limit <= 10000:
            raise Blocked("Public tester limit must be 1–10000")
        wanted = {"publicLinkEnabled": True, "publicLinkLimitEnabled": True, "publicLinkLimit": limit}
        if any(group["attributes"].get(k) != v for k, v in wanted.items()):
            gid = identifier(group["id"])
            call(session, "PATCH", APPLE + f"/v1/betaGroups/{gid}", json={"data": {
                "type": "betaGroups", "id": gid, "attributes": wanted}})
        print("Public link enabled; retrieve link in App Store Connect")
    print("TestFlight external build assigned")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("platform", choices=["android", "ios"])
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if args.apply and not flag("SCHOOLDAY_AUTO_TEST_PROMOTION"):
        raise Blocked("Test promotion is not enabled")
    if args.platform == "android":
        from google.auth.transport.requests import AuthorizedSession
        from google.oauth2 import service_account
        credentials = service_account.Credentials.from_service_account_info(
            json.loads(os.environ["GOOGLE_PLAY_SERVICE_ACCOUNT_JSON"]),
            scopes=["https://www.googleapis.com/auth/androidpublisher"])
        with AuthorizedSession(credentials) as session:
            google_manage(session, args.apply)
    else:
        import jwt
        import requests
        now = int(time.time())
        token = jwt.encode({"iss": os.environ["APP_STORE_CONNECT_ISSUER_ID"], "iat": now,
                            "exp": now + 600, "aud": "appstoreconnect-v1"},
                           os.environ["APP_STORE_CONNECT_PRIVATE_KEY"], algorithm="ES256",
                           headers={"kid": os.environ["APP_STORE_CONNECT_KEY_ID"], "typ": "JWT"})
        with requests.Session() as session:
            session.headers["Authorization"] = "Bearer " + token
            apple_manage(session, args.apply)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("Testing manager blocked: " + (str(exc) if isinstance(exc, Blocked) else type(exc).__name__), file=sys.stderr)
        sys.exit(1)
