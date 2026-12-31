#!/usr/bin/env python3
"""Detached, exact reviewed candidate validation. Never authorizes integration."""
import base64
import hashlib
import struct
import zlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.request
import tempfile

SHA = re.compile(r"[a-f0-9]{40}")
TASK = re.compile(r"SD-[0-9]{3,6}")
MAX_PACK_B64 = 60_000
MAX_FILES = 48
MAX_BYTES = 2 * 1024 * 1024
REVIEW_DIR = ".memory/candidate-reviews/"
# Restricted exact branding asset. No other binary is reviewable.
# The exact approved SHA-256 and byte count are deliberately pinned.
ICON_TASK = "SD-089"
ICON_PATH = "apps/ios/Schoolday/Assets.xcassets/AppIcon.appiconset/AppIcon.png"
ICON_SHA256 = "6061137812dd570a520c4375767bf88241527aef037e7689650922ca6e40d5ff"
ICON_BYTES = 39285
ICON_MAX_BYTES = 64 * 1024
# Only these existing workflow definitions may be reviewed as data. The executing
# review workflow, its verifier and acceptance contracts cannot be changed.
WORKFLOWS = {
    ".github/workflows/" + name for name in (
        "api-ci.yml", "database-ci.yml", "build-web.yml", "build-native.yml",
        "release-scheduler-ci.yml", "deploy-web.yml", "publish-android.yml",
        "publish-ios.yml", "messaging-ci.yml", "offline-browser-ci.yml",
    )
}


def git(*args, data=None, env=None):
    return subprocess.run(
        ["git", "--no-replace-objects", "-c", "core.hooksPath=/dev/null",
         "-c", "core.fsmonitor=false", *args], input=data, capture_output=True,
        check=True, timeout=90, env=env,
    ).stdout


def parent(revision):
    values = git("rev-list", "--parents", "-1", revision).decode().split()
    if len(values) != 2 or values[0] != revision:
        raise ValueError("A single-parent commit is required")
    return values[1]


def permitted(path):
    if path in WORKFLOWS or path == ".gitignore":
        return True
    parts = path.split("/")
    if len(parts) < 2 or parts[0] not in ("apps", "packages", "database", "scripts", "docs"):
        return False
    if any(not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]*", p) for p in parts):
        return False
    if re.search(r"(^|[._/-])(secrets?|credentials?|keystore|env|private-key|node_modules)([._/-]|$)", path, re.I):
        return False
    if re.search(r"\.(pem|key|p12|pfx|jks|mobileprovision)$", path, re.I):
        return False
    if parts[0] == "scripts" and (parts[-1].startswith(("verify-reviewed-candidate", "test-reviewed-candidate", "reviewed-candidate"))
                                    or parts[-1] in ("verify-ai-candidate.py", "test-ai-candidate.py", "check-reviewed-candidate.py")):
        return False
    return True


def entry(revision, path):
    value = git("ls-tree", "-z", revision, "--", path)
    if not value:
        return None
    header, name = value[:-1].split(b"\t", 1)
    mode, kind, blob = header.decode().split()
    if name.decode() != path or kind != "blob" or mode not in ("100644", "100755") or not SHA.fullmatch(blob):
        raise ValueError("Invalid file identity")
    return {"mode": mode, "blob": blob}


def validate_reviewed_bytes(task, path, raw):
    if path != ICON_PATH:
        if b"\0" in raw:
            raise ValueError("Binary candidate file")
        raw.decode("utf-8")
        return
    if (task != ICON_TASK or len(raw) != ICON_BYTES or len(raw) > ICON_MAX_BYTES
            or hashlib.sha256(raw).hexdigest() != ICON_SHA256
            or not raw.startswith(b"\x89PNG\r\n\x1a\n")):
        raise ValueError("Unapproved iOS icon bytes")
    # The approved generator emits only IHDR, IDAT, IEND. Enforce bounds,
    # CRCs, 8-bit truecolour (no alpha or tRNS), and no trailing bytes.
    pos = 8
    chunks = []
    while pos < len(raw):
        if len(raw) - pos < 12:
            raise ValueError("Incomplete PNG chunk")
        length = int.from_bytes(raw[pos:pos+4], "big")
        end = pos + 12 + length
        if end > len(raw):
            raise ValueError("PNG chunk exceeds file bounds")
        kind = raw[pos+4:pos+8]
        data = raw[pos+8:end-4]
        if zlib.crc32(kind + data) != int.from_bytes(raw[end-4:end], "big"):
            raise ValueError("PNG chunk checksum mismatch")
        if kind == b"IHDR" and (length != 13 or struct.unpack(">IIBBBBB", data)
                                 != (1024, 1024, 8, 2, 0, 0, 0)):
            raise ValueError("Icon is not opaque 1024x1024 RGB")
        if kind == b"IDAT" and not length:
            raise ValueError("Empty PNG image data")
        if kind == b"IEND" and length:
            raise ValueError("Invalid PNG end")
        chunks.append(kind)
        # This exact pinned file uses a single compressed data chunk.
        if chunks != [b"IHDR", b"IDAT", b"IEND"][:len(chunks)]:
            raise ValueError("Unexpected PNG chunks")
        pos = end
    if chunks != [b"IHDR", b"IDAT", b"IEND"]:
        raise ValueError("Incomplete PNG")

def changes(base, candidate, task=None):
    rows = git("diff-tree", "--no-commit-id", "-r", "--no-renames", "--name-status", "-z", base, candidate).split(b"\0")
    if rows[-1] != b"" or (len(rows)-1) % 2 or not 1 <= (len(rows)-1)//2 <= MAX_FILES:
        raise ValueError("Invalid changed-file inventory")
    result = {}
    size = 0
    for i in range(0, len(rows)-1, 2):
        action, path = rows[i], rows[i+1].decode("utf-8")
        if action not in (b"A", b"M") or not permitted(path) or path in result:
            raise ValueError("Unreviewable candidate path")
        before, after = entry(base, path), entry(candidate, path)
        if after is None or after["mode"] != (before["mode"] if before else "100644") or (action == b"M") != bool(before):
            raise ValueError("Unexpected file mode or addition")
        if path in WORKFLOWS and before is None:
            raise ValueError("New workflows are outside reviewed scope")
        size += int(git("cat-file", "-s", after["blob"]))
        if size > MAX_BYTES:
            raise ValueError("Reviewed files exceed size limit")
        raw = git("cat-file", "blob", after["blob"])
        validate_reviewed_bytes(task, path, raw)
        result[path] = {"before": before, "after": after}
    git("diff", "--check", base, candidate)
    return result


def task_present(base, task):
    raw = git("show", base + ":.memory/implementation-backlog.json")
    if len(raw) > 4_000_000:
        raise ValueError("Oversized task tracker")
    matches = [t for t in json.loads(raw)["tasks"] if t["id"] == task]
    if (len(matches) != 1 or matches[0].get("implementationStatus") in ("completed", "acceptance_pending", "blocked")
            or matches[0].get("status") not in ("partial", "not_started", "in_progress", "closed_unverified", "implemented")):
        raise ValueError("Task no longer available for review")


def prepare(task, base, candidate):
    """Generate a local draft only; a reviewer must inspect every diff before using it."""
    if not TASK.fullmatch(task) or not SHA.fullmatch(base) or not SHA.fullmatch(candidate) or parent(candidate) != base:
        raise ValueError("Invalid review identity")
    task_present(base, task)
    return {"schema": 1, "taskId": task, "reviewedBase": base, "changes": changes(base, candidate, task)}


def read_review(task, base):
    review_path = REVIEW_DIR + task + ".json"
    reviewed_base = parent(base)
    # The review receipt must be the sole change in the latest main commit.
    rows = git("diff-tree", "--no-commit-id", "-r", "--no-renames", "--name-status", "-z", reviewed_base, base).split(b"\0")
    if rows not in ([b"A", review_path.encode(), b""], [b"M", review_path.encode(), b""]):
        raise ValueError("Stale or mixed review commit")
    if entry(base, review_path)["mode"] != "100644":
        raise ValueError("Invalid review receipt mode")
    raw = git("show", base + ":" + review_path)
    if len(raw) > 48_000:
        raise ValueError("Oversized review receipt")
    review = json.loads(raw)
    if (not isinstance(review, dict) or set(review) != {"schema", "taskId", "reviewedBase", "changes"}
            or type(review["schema"]) is not int or review["schema"] != 1 or review["taskId"] != task
            or review["reviewedBase"] != reviewed_base):
        raise ValueError("Review is not bound to this main parent")
    task_present(base, task)
    return review


def verify(task, base, candidate, encoded, event_sha, event_ref):
    if (not TASK.fullmatch(task) or not SHA.fullmatch(base) or not SHA.fullmatch(candidate)
            or candidate == base or event_sha != base or event_ref != "refs/heads/main"
            or not encoded or len(encoded) > MAX_PACK_B64):
        raise ValueError("Invalid exact main review dispatch")
    if git("rev-parse", "HEAD").decode().strip() != base or git("status", "--porcelain"):
        raise ValueError("Checkout differs from dispatched main")
    review = read_review(task, base)
    pack = base64.b64decode(encoded, validate=True)
    if len(pack) < 32 or not pack.startswith(b"PACK") or not 1 <= int.from_bytes(pack[8:12], "big") <= 512:
        raise ValueError("Invalid object inventory")
    git("index-pack", "--stdin", "--fix-thin", "--strict", data=pack)
    if git("cat-file", "-t", candidate).strip() != b"commit" or parent(candidate) != base:
        raise ValueError("Candidate must be an exact child of review commit")
    if changes(base, candidate, task) != review["changes"]:
        raise ValueError("Candidate does not exactly match the reviewed patch")
    git("checkout", "--detach", candidate)
    if git("rev-parse", "HEAD").decode().strip() != candidate or git("status", "--porcelain"):
        raise ValueError("Candidate checkout failed")
    print("Verified reviewed candidate " + candidate + " on " + base + " for " + task)
    return task, candidate


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("Unexpected GitHub API redirect")


def read_blob(blob, token, remaining):
    if not SHA.fullmatch(blob) or not token or not 0 < remaining <= MAX_BYTES:
        raise ValueError("Invalid blob request")
    request = urllib.request.Request(
        "https://api.github.com/repos/aidilazharo/schoolday/git/blobs/" + blob,
        headers={"Authorization": "Bearer " + token, "Accept": "application/vnd.github+json",
                 "X-GitHub-Api-Version": "2022-11-28"},
    )
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=30) as response:
        limit = remaining * 2 + 8192
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError("Oversized blob response")
    value = json.loads(data)
    if (value.get("sha") != blob or value.get("encoding") != "base64"
            or type(value.get("size")) is not int or not 0 <= value["size"] <= remaining):
        raise ValueError("Invalid blob identity")
    raw = base64.b64decode("".join(value["content"].splitlines()), validate=True)
    if len(raw) != value["size"]:
        raise ValueError("Invalid blob size")
    return raw


def canonical_commit(base, tree):
    # A fixed synthetic identity defines the SAME detached candidate in every job.
    # It is not an author attribution or a remote source integration commit.
    env = dict(os.environ, GIT_AUTHOR_NAME="Schoolday reviewed validation",
               GIT_AUTHOR_EMAIL="reviewed-validation@example.invalid",
               GIT_COMMITTER_NAME="Schoolday reviewed validation",
               GIT_COMMITTER_EMAIL="reviewed-validation@example.invalid",
               GIT_AUTHOR_DATE="2000-01-01T00:00:00Z", GIT_COMMITTER_DATE="2000-01-01T00:00:00Z")
    return git("-c", "commit.gpgSign=false", "commit-tree", tree, "-p", base,
               data=b"Exact reviewed candidate\n", env=env).decode().strip()


def receipt_task(base):
    reviewed_base = parent(base)
    rows = git("diff-tree", "--no-commit-id", "-r", "--no-renames", "--name-status", "-z", reviewed_base, base).split(b"\0")
    if len(rows) != 3 or rows[0] not in (b"A", b"M") or rows[2] != b"":
        raise ValueError("Receipt must be the sole change")
    match = re.fullmatch(re.escape(REVIEW_DIR) + r"(SD-[0-9]{3,6})\.json", rows[1].decode())
    if not match:
        raise ValueError("Not a reviewed receipt")
    return match[1]


def reconstruct_receipt(base, fetch_blob):
    task = receipt_task(base)
    review = read_review(task, base)
    reviewed = review["changes"]
    if not isinstance(reviewed, dict) or not 1 <= len(reviewed) <= MAX_FILES:
        raise ValueError("Invalid review inventory")
    size = 0
    with tempfile.TemporaryDirectory() as temp:
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(temp) / "index"))
        git("read-tree", base, env=env)
        for path, row in sorted(reviewed.items()):
            if not permitted(path) or not isinstance(row, dict) or set(row) != {"before", "after"}:
                raise ValueError("Invalid reviewed path")
            before, after = entry(base, path), row["after"]
            if (before != row["before"] or not isinstance(after, dict) or set(after) != {"mode", "blob"}
                    or after["mode"] != (before["mode"] if before else "100644")
                    or not SHA.fullmatch(after["blob"]) or (path in WORKFLOWS and before is None)):
                raise ValueError("Invalid reviewed file identities")
            raw = fetch_blob(after["blob"], MAX_BYTES - size)
            size += len(raw)
            if size > MAX_BYTES:
                raise ValueError("Invalid reviewed source")
            validate_reviewed_bytes(task, path, raw)
            found = git("hash-object", "-w", "--stdin", data=raw).decode().strip()
            if found != after["blob"]:
                raise ValueError("Blob bytes do not match approved hash")
            git("update-index", "--add", "--cacheinfo", after["mode"], found, path, env=env)
        tree = git("write-tree", env=env).decode().strip()
    candidate = canonical_commit(base, tree)
    if changes(base, candidate, task) != reviewed:
        raise ValueError("Reconstruction differs from exact review")
    return task, candidate


def verify_receipt(base, ref, event_before, fetch_blob):
    if (not SHA.fullmatch(base) or ref != "refs/heads/main" or event_before != parent(base)
            or git("rev-parse", "HEAD").decode().strip() != base or git("status", "--porcelain")):
        raise ValueError("Invalid exact main receipt push")
    task, candidate = reconstruct_receipt(base, fetch_blob)
    git("checkout", "--detach", candidate)
    if git("rev-parse", "HEAD").decode().strip() != candidate or git("status", "--porcelain"):
        raise ValueError("Candidate checkout failed")
    print("Verified reviewed candidate " + candidate + " on " + base + " for " + task)
    return task, candidate


if __name__ == "__main__":
    try:
        if len(sys.argv) == 5 and sys.argv[1] == "prepare":
            print(json.dumps(prepare(*sys.argv[2:]), indent=2))
        elif len(sys.argv) == 1:
            if os.getenv("REVIEW_TRANSPORT") == "receipt":
                if os.getenv("GITHUB_EVENT_NAME") != "push":
                    raise ValueError("Receipt validation requires a push event")
                with open(os.environ["GITHUB_EVENT_PATH"]) as event_file:
                    event = json.load(event_file)
                token = os.environ.pop("REVIEW_BLOB_TOKEN", "")
                # Token is scoped to the verification step only.
                task, candidate = verify_receipt(os.getenv("GITHUB_SHA", ""), os.getenv("GITHUB_REF", ""),
                                                 event.get("before"), lambda blob, remaining: read_blob(blob, token, remaining))
            else:
                task, candidate = verify(*(os.getenv(key, "") for key in ("REVIEW_TASK", "CANDIDATE_BASE", "CANDIDATE_SHA", "CANDIDATE_PACK", "GITHUB_SHA", "GITHUB_REF")))
            if os.getenv("GITHUB_OUTPUT"):
                with open(os.environ["GITHUB_OUTPUT"], "a") as output:
                    output.write(f"task={task}\ncandidate={candidate}\n")
        else:
            raise ValueError("Invalid invocation")
    except (ValueError, OSError, KeyError, TypeError, AttributeError, subprocess.SubprocessError):
        print("Reviewed candidate verification failed; no application checks were run.", file=sys.stderr)
        sys.exit(1)
