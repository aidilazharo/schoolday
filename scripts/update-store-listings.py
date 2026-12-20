#!/usr/bin/env python3
"""Synchronize approved store branding and text inside serialized release workflows."""
import argparse
import hashlib
import importlib.util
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
    def __init__(self, message, *, review_mode=None):
        super().__init__(message)
        self.review_mode = review_mode

_assets_spec = importlib.util.spec_from_file_location("store_media", ROOT / "scripts/store-media.py")
assets = importlib.util.module_from_spec(_assets_spec)
_assets_spec.loader.exec_module(assets)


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
        # Report a fixed operation name, never a URL, edit ID, raw response or credential.
        parsed = urlparse(url)
        operation = "request"
        if parsed.hostname == "androidpublisher.googleapis.com":
            if parsed.path.endswith(":validate"):
                operation = "edits.validate"
            elif parsed.path.endswith(":commit"):
                operation = "edits.commit"
            elif parsed.path.endswith("/edits"):
                operation = "edits.insert"
            elif "/listings/" in parsed.path and parsed.path.startswith("/upload/"):
                operation = "images.upload"
            elif "/listings" in parsed.path:
                operation = "listings/images"
            else:
                operation = "edits"
        reason = ""
        review_mode = None
        try:
            error = response.json().get("error", {})
            status = error.get("status")
            details = error.get("details", [])
            reasons = {d.get("reason") for d in details if isinstance(d, dict) and isinstance(d.get("reason"), str)}
            message = str(error.get("message", "")).lower()
            if "CHANGES_ALREADY_IN_REVIEW" in reasons or "already have changes in review" in message:
                reason = "; changes already in review: wait for review completion"
            elif operation == "edits.commit" and response.status_code == 400 and "changesnotsentforreview" in message:
                if "must not be set" in message or "are sent for review automatically" in message:
                    review_mode = "automatic_required"
                    reason = "; Play requires automatic review submission; the hold-for-review setting cannot be used"
                elif "cannot be sent for review automatically" in message or ("set" in message and "true" in message):
                    review_mode = "manual_required"
                    reason = "; Play requires the edit to be held for manual submission"
                else:
                    reason = "; Play rejected the review submission setting; check Publishing overview and SCHOOLDAY_GOOGLE_LISTING_SEND_FOR_REVIEW"
            elif operation == "edits.commit" and response.status_code == 400 and ("app content" in message or "declaration" in message):
                reason = "; complete required app content declarations in Play Console"
            elif status in ("INVALID_ARGUMENT", "FAILED_PRECONDITION", "PERMISSION_DENIED", "NOT_FOUND", "RESOURCE_EXHAUSTED", "ABORTED"):
                reason = "; " + status
        except (ValueError, TypeError, AttributeError):
            pass
        raise StoreError(f"Store API {method} {operation} HTTP {response.status_code}{reason}", review_mode=review_mode)
    return response.json() if response.content else {}


def delta(current, wanted):
    return {key: value for key, value in wanted.items() if current.get(key) != value}


def google_send_for_review(value):
    """Default to the owner's authorized automatic review submission."""
    setting = (value or "").strip().lower()
    if setting in ("", "true"):
        return True
    if setting == "false":
        return False
    raise StoreError("SCHOOLDAY_GOOGLE_LISTING_SEND_FOR_REVIEW must be true or false")


def google_sync(session, manifest, icon=None, screenshots=None, *, send_for_review=False):
    screenshots = screenshots or {}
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
            media = screenshots.get(locale, {})
            for image_type, files in media.items():
                image_path = path + "/listings/" + quote(locale, safe="") + "/" + image_type
                existing_images = request(session, "GET", image_path).get("images", [])
                desired = [hashlib.sha256(raw).hexdigest() for _, raw in files]
                if [str(img.get("sha256", "")).lower() for img in existing_images] == desired:
                    continue
                # Google edits are transactional: do not commit a partial replacement.
                if existing_images:
                    request(session, "DELETE", image_path)
                upload_path = image_path.replace("https://androidpublisher.googleapis.com/", "https://androidpublisher.googleapis.com/upload/", 1)
                for _, raw in files:
                    request(session, "POST", upload_path, params={"uploadType": "media"}, data=raw, headers={"Content-Type": "image/png"})
                changed += 1
        if not changed:
            print("Android store listing: no changes")
            return
        request(session, "POST", path + ":validate")
        # Only the operator-enabled, serialized listing workflow may reach this commit.
        # Google rejects an explicitly supplied changesNotSentForReview
        # parameter when automatic review submission is required. Omit it
        # only when the operator has explicitly opted into submission.
        params = {"changesInReviewBehavior": "ERROR_IF_IN_REVIEW"}
        if not send_for_review:
            params["changesNotSentForReview"] = "true"
        try:
            request(session, "POST", path + ":commit", params=params)
        except StoreError as error:
            if not send_for_review or error.review_mode != "manual_required":
                raise
            # A rejected app may only accept an edit held for manual review.
            # Keep the in-review conflict check on the retry.
            held_params = {**params, "changesNotSentForReview": "true"}
            request(session, "POST", path + ":commit", params=held_params)
            print("Android listing saved; Play Console submission is required")
        committed = True
        print(f"Android listing edit committed: {changed} localization(s); check Play Console review status")
    finally:
        if not committed:
            # Preserve the original validation/commit failure if cleanup also fails.
            original_failure = sys.exc_info()[0] is not None
            try:
                request(session, "DELETE", path)
            except StoreError:
                if not original_failure:
                    raise
                print("Android edit cleanup failed; original error preserved", file=sys.stderr)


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


def apple_upload_screenshot(session, set_id, filename, raw):
    import requests
    checksum = hashlib.md5(raw).hexdigest()
    payload = {"data": {"type": "appScreenshots", "attributes": {"fileName": filename, "fileSize": len(raw)},
                         "relationships": {"appScreenshotSet": {"data": {"type": "appScreenshotSets", "id": set_id}}}}}
    data = request(session, "POST", APPLE + "/v1/appScreenshots", json=payload)["data"]
    sid = quote(data["id"], safe="")
    operations = data["attributes"]["uploadOperations"]
    spans = []
    for operation in operations:
        offset, length = operation["offset"], operation["length"]
        url = operation["url"]
        parsed = urlparse(url)
        if (type(offset) is not int or type(length) is not int or offset < 0 or length <= 0
                or offset + length > len(raw) or parsed.scheme != "https" or not parsed.hostname
                or parsed.username or parsed.password or operation["method"] != "PUT"):
            raise StoreError("Invalid screenshot upload operation")
        spans.append((offset, offset + length))
    end = 0
    for start, stop in sorted(spans):
        if start != end:
            raise StoreError("Invalid screenshot upload range")
        end = stop
    if end != len(raw):
        raise StoreError("Incomplete screenshot upload range")
    try:
        for operation in operations:
            offset, length = operation["offset"], operation["length"]
            headers = {h["name"]: h["value"] for h in operation["requestHeaders"]}
            # Never forward the App Store Connect bearer token to signed asset URLs.
            response = requests.put(operation["url"], data=raw[offset:offset+length], headers=headers,
                                    timeout=60, allow_redirects=False)
            if not 200 <= response.status_code < 300:
                raise StoreError("Screenshot asset upload failed")
        request(session, "PATCH", APPLE + "/v1/appScreenshots/" + sid,
                json={"data": {"type": "appScreenshots", "id": data["id"],
                               "attributes": {"uploaded": True, "sourceFileChecksum": checksum}}})
    except Exception:
        # Clean up only our new reservation, not existing approved screenshots.
        request(session, "DELETE", APPLE + "/v1/appScreenshots/" + sid)
        raise

def apple_sync_media(session, loc_id, media):
    loc = quote(loc_id, safe="")
    sets = {row["attributes"]["screenshotDisplayType"]: row["id"]
            for row in apple_pages(session, "/v1/appStoreVersionLocalizations/" + loc + "/appScreenshotSets")}
    for display, files in media.items():
        set_id = sets.get(display)
        if set_id is None:
            payload = {"data": {"type": "appScreenshotSets", "attributes": {"screenshotDisplayType": display},
                                 "relationships": {"appStoreVersionLocalization": {"data": {"type": "appStoreVersionLocalizations", "id": loc_id}}}}}
            set_id = request(session, "POST", APPLE + "/v1/appScreenshotSets", json=payload)["data"]["id"]
        rows = list(apple_pages(session, "/v1/appScreenshotSets/" + quote(set_id, safe="") + "/appScreenshots"))
        # Preserve existing unrelated media. Never erase a complete approved set to upload an unverified one.
        desired = {name: hashlib.md5(raw).hexdigest() for name, raw in files}
        present = {}
        for row in rows:
            attrs = row["attributes"]
            name = attrs.get("fileName")
            if name not in desired or attrs.get("sourceFileChecksum") != desired[name]:
                raise StoreError("Existing Apple screenshot set differs; review and replace it in App Store Connect")
            if attrs.get("assetDeliveryState", {}).get("state") == "FAILED":
                raise StoreError("Apple screenshot processing failed; inspect the asset in App Store Connect")
            present[name] = attrs
        for name, raw in files:
            if name not in present:
                apple_upload_screenshot(session, set_id, name, raw)
        verify_apple_set(session, set_id, desired)
        print(f"Apple screenshot set {display}: {len(desired)} assets processed and verified")

def verify_apple_set(session, set_id, desired=None, attempts=12, interval=10):
    """Wait for Apple processing, verifying exact reviewed checksums when supplied."""
    for attempt in range(attempts):
        rows = list(apple_pages(session, "/v1/appScreenshotSets/" + quote(set_id, safe="") + "/appScreenshots"))
        attrs = [row["attributes"] for row in rows]
        states = [(a.get("assetDeliveryState") or {}).get("state") for a in attrs]
        if "FAILED" in states:
            raise StoreError("Apple screenshot processing failed; inspect the asset in App Store Connect")
        if attrs and all(state == "COMPLETE" for state in states):
            if desired is not None and (
                len(attrs) != len(desired) or
                {a.get("fileName"): a.get("sourceFileChecksum") for a in attrs} != desired
            ):
                raise StoreError("Apple screenshot checksum or count verification mismatch")
            return len(attrs)
        if attempt + 1 < attempts:
            time.sleep(interval)
    raise StoreError("Apple screenshot assets are absent or not yet processed; listing is not verified")


def verify_apple_required_media(session, loc_id):
    sets = {row["attributes"]["screenshotDisplayType"]: row["id"]
            for row in apple_pages(session, "/v1/appStoreVersionLocalizations/" + quote(loc_id, safe="") + "/appScreenshotSets")}
    required = [("APP_IPHONE_61",), ("APP_IPHONE_67", "APP_IPHONE_65"), ("APP_IPAD_PRO_3GEN_129",)]
    missing = [" or ".join(group) for group in required if not any(kind in sets for kind in group)]
    if missing:
        raise StoreError("Missing required English (UK) screenshot sets: " + ", ".join(missing)
                         + "; capture, review and commit native assets before rerunning")
    for group in required:
        candidates = [sets[kind] for kind in group if kind in sets]
        for set_id in candidates:
            rows = list(apple_pages(session, "/v1/appScreenshotSets/" + quote(set_id, safe="") + "/appScreenshots"))
            if rows:
                verify_apple_set(session, set_id)
                break
        else:
            raise StoreError("Empty English (UK) screenshot set: " + " or ".join(group))
    print("English (UK) iPhone medium, iPhone large and iPad screenshot sets verified")


def apple_sync(session, manifest, screenshots=None):
    screenshots = screenshots or {}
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
        uk_draft = False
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
            loc_id = localization["id"]
            if state in DRAFT and current["locale"] == "en-GB":
                uk_draft = True
            if state in DRAFT and current["locale"] in screenshots:
                apple_sync_media(session, loc_id, screenshots[current["locale"]])
            patch = delta(current, wanted)
            if not patch:
                if state in DRAFT and current["locale"] == "en-GB":
                    verify_apple_required_media(session, loc_id)
                continue
            payload = {"data": {"type": "appStoreVersionLocalizations", "id": loc_id, "attributes": patch}}
            url = APPLE + "/v1/appStoreVersionLocalizations/" + quote(loc_id, safe="")
            request(session, "PATCH", url, json=payload)
            actual = request(session, "GET", url)["data"]["attributes"]
            if delta(actual, wanted):
                raise StoreError("Apple listing verification mismatch")
            count += 1
            if state in DRAFT and current["locale"] == "en-GB":
                verify_apple_required_media(session, loc_id)
        if state in DRAFT and not uk_draft:
            print("English (UK) localization absent; existing editable localizations only")
    print(f"iOS listing: {count} localization(s) changed; existing editable versions only")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("platform", choices=("android", "ios", "validate"))
    args = parser.parse_args()
    manifest = load_manifest()
    if args.platform == "validate":
        assets.load("android", manifest)
        assets.load("ios", manifest)
        print("Store listing metadata and any supplied screenshot sets validated")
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
            google_sync(session, manifest, (ROOT / "store-listing/generated/icon.png").read_bytes(), assets.load("android", manifest),
                        send_for_review=google_send_for_review(os.environ.get("SCHOOLDAY_GOOGLE_LISTING_SEND_FOR_REVIEW")))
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
            apple_sync(session, manifest, assets.load("ios", manifest))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # Never emit response bodies, credential material or generated tokens.
        print("Store listing failed: " + (str(exc) if isinstance(exc, StoreError) else type(exc).__name__), file=sys.stderr)
        sys.exit(1)

