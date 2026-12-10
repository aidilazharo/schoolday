#!/usr/bin/env python3
"""Synchronize approved store branding and text inside serialized release workflows."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import time
from urllib.parse import quote, urlparse

ROOT = Path(__file__).resolve().parents[1]
PLAY = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/"
APPLE = "https://api.appstoreconnect.apple.com"
DRAFT = {"PREPARE_FOR_SUBMISSION"}
LIVE = {"READY_FOR_DISTRIBUTION", "READY_FOR_SALE"}


class StoreError(Exception):
    pass


def load_manifest():
    data = json.loads((ROOT / "store-listing/metadata.json").read_text())
    if (data.get("schema"), data.get("androidPackage"), data.get("appleAppId"), data.get("appleBundleId")) != (
        1, "com.schoolday.aidilazhar", "6842745633", "com.schoolday.aidilazhar"
    ):
        raise StoreError("Unexpected store identity")
    for item in data["content"].values():
        for key, limit in {"title": 30, "short": 80, "description": 4000, "promo": 170}.items():
            value = item[key]
            if not isinstance(value, str) or not value.strip() or len(value) > limit:
                raise StoreError("Invalid metadata field: " + key)
    for platform in ("androidLocales", "iosLocales"):
        for locale, language in data[platform].items():
            if not re.fullmatch(r"[a-z]{2}(?:-[A-Z]{2})?", locale) or language not in data["content"]:
                raise StoreError("Invalid locale configuration")
    return data


def request(session, method, url, **kwargs):
    response = session.request(method, url, timeout=30, allow_redirects=False, **kwargs)
    if not 200 <= response.status_code < 300:
        raise StoreError(f"Store API {method} HTTP {response.status_code}")
    return response.json() if response.content else {}


def delta(current, wanted):
    return {key: value for key, value in wanted.items() if current.get(key) != value}


def google_sync(session, manifest, icon=None):
    if icon is not None and (not icon.startswith(b"\x89PNG\r\n\x1a\n") or len(icon)>1024*1024):
        raise StoreError("Invalid Google Play icon")
    icon_hash = hashlib.sha256(icon).hexdigest() if icon is not None else None
    base = PLAY + manifest["androidPackage"] + "/edits"
    edit = request(session, "POST", base, json={})["id"]
    if not isinstance(edit, str) or not edit:
        raise StoreError("Invalid Google edit ID")
    path = base + "/" + quote(edit, safe="")
    committed = False
    try:
        rows = request(session, "GET", path + "/listings").get("listings", [])
        existing = {item["language"]: item for item in rows}
        changed = 0
        if not existing:
            # Bootstrap the approved primary English listing if Play has no localization yet.
            item = manifest["content"][manifest["androidLocales"]["en-US"]]
            wanted = {"title": item["title"], "shortDescription": item["short"], "fullDescription": item["description"]}
            request(session, "PUT", path + "/listings/en-US", json={**wanted, "language": "en-US"})
            existing["en-US"] = wanted
            changed += 1
        for locale, language in manifest["androidLocales"].items():
            item = manifest["content"][language]
            # Only update existing localizations; preserve video, screenshots and other images.
            if locale not in existing:
                print(f"Android {locale}: localization not present; skipped")
                continue
            wanted = {"title": item["title"], "shortDescription": item["short"], "fullDescription": item["description"]}
            patch = delta(existing[locale], wanted)
            if patch:
                request(session, "PATCH", path + "/listings/" + quote(locale, safe=""), json=patch)
                changed += 1
            if icon is not None:
                image_path = path + "/listings/" + quote(locale, safe="") + "/icon"
                images = request(session, "GET", image_path).get("images", [])
                if not any(str(img.get("sha256", "")).lower() == icon_hash for img in images):
                    if images:
                        request(session, "DELETE", image_path)
                    upload_path = image_path.replace("https://androidpublisher.googleapis.com/", "https://androidpublisher.googleapis.com/upload/", 1)
                    request(session, "POST", upload_path, params={"uploadType": "media"}, data=icon, headers={"Content-Type": "image/png"})
                    changed += 1
        if not changed:
            print("Android store listing: no changes")
            return
        request(session, "POST", path + ":validate")
        # Only the operator-enabled, serialized listing workflow may reach this commit.
        request(session, "POST", path + ":commit", params={"changesNotSentForReview": "true"})
        committed = True
        print(f"Android listing edit committed: {changed} localization(s); check Play Console review status")
    finally:
        if not committed:
            request(session, "DELETE", path)


def apple_pages(session, path, params=None):
    url = APPLE + path
    for _ in range(20):
        result = request(session, "GET", url, params=params)
        yield from result["data"]
        url = (result.get("links") or {}).get("next")
        if not url:
            return
        parsed = urlparse(url)
        if parsed.scheme != "https" or parsed.netloc != "api.appstoreconnect.apple.com":
            raise StoreError("Invalid Apple pagination link")
        params = None
    raise StoreError("Apple pagination limit exceeded")


def apple_sync(session, manifest):
    app_path = "/v1/apps/" + manifest["appleAppId"]
    app = request(session, "GET", APPLE + app_path)["data"]
    if app["attributes"]["bundleId"] != manifest["appleBundleId"]:
        raise StoreError("Apple bundle ID mismatch")
    versions = list(apple_pages(session, app_path + "/appStoreVersions", {"filter[platform]": "IOS", "limit": 50}))
    count = 0
    for version in versions:
        attrs = version["attributes"]
        state = attrs.get("appVersionState") or attrs.get("appStoreState")
        if attrs.get("platform") != "IOS" or state not in DRAFT | LIVE:
            continue
        version_id = quote(version["id"], safe="")
        locales = list(apple_pages(session, "/v1/appStoreVersions/" + version_id + "/appStoreVersionLocalizations", {"limit": 50}))
        for localization in locales:
            current = localization["attributes"]
            language = manifest["iosLocales"].get(current["locale"])
            if language is None:
                continue
            item = manifest["content"][language]
            # Live versions get promotional text only. Never submit or release an app version.
            wanted = {"promotionalText": item["promo"]}
            if state in DRAFT:
                wanted["description"] = item["description"]
            patch = delta(current, wanted)
            if not patch:
                continue
            loc_id = localization["id"]
            payload = {"data": {"type": "appStoreVersionLocalizations", "id": loc_id, "attributes": patch}}
            url = APPLE + "/v1/appStoreVersionLocalizations/" + quote(loc_id, safe="")
            request(session, "PATCH", url, json=payload)
            actual = request(session, "GET", url)["data"]["attributes"]
            if delta(actual, wanted):
                raise StoreError("Apple listing verification mismatch")
            count += 1
    print(f"iOS listing: {count} localization(s) changed; existing editable versions only")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("platform", choices=("android", "ios", "validate"))
    args = parser.parse_args()
    manifest = load_manifest()
    if args.platform == "validate":
        print("Store listing metadata validated")
        return
    # Enforce explicit workflow approval; do not use production credentials on arbitrary runs.
    if os.environ.get("SCHOOLDAY_STORE_LISTINGS_ENABLED") != "true":
        raise StoreError("Store listing updates are not enabled")
    if args.platform == "android":
        from google.auth.transport.requests import AuthorizedSession
        from google.oauth2 import service_account
        credentials = service_account.Credentials.from_service_account_info(
            json.loads(os.environ["GOOGLE_PLAY_SERVICE_ACCOUNT_JSON"]),
            scopes=["https://www.googleapis.com/auth/androidpublisher"],
        )
        with AuthorizedSession(credentials) as session:
            google_sync(session, manifest, (ROOT / "store-listing/generated/icon.png").read_bytes())
    else:
        import jwt
        import requests
        now = int(time.time())
        token = jwt.encode(
            {"iss": os.environ["APP_STORE_CONNECT_ISSUER_ID"], "iat": now, "exp": now + 600, "aud": "appstoreconnect-v1"},
            os.environ["APP_STORE_CONNECT_PRIVATE_KEY"], algorithm="ES256",
            headers={"kid": os.environ["APP_STORE_CONNECT_KEY_ID"], "typ": "JWT"},
        )
        with requests.Session() as session:
            session.headers["Authorization"] = "Bearer " + token
            apple_sync(session, manifest)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # Never emit response bodies, credential material or generated tokens.
        print("Store listing failed: " + (str(exc) if isinstance(exc, StoreError) else type(exc).__name__), file=sys.stderr)
        sys.exit(1)
