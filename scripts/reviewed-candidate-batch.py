#!/usr/bin/env python3
"""Branchless read-only validation of up to three independent reviewed candidates.

A batch receipt changes only one metadata path at exact main. Each slot is an
ordinary reviewed patch and reconstructs its own deterministic child of that
receipt. This is not a main integration or release authorization.
"""
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

LEGACY_PATH = Path(__file__).with_name("verify-reviewed-candidate.py")
SPEC = importlib.util.spec_from_file_location("legacy_review", LEGACY_PATH)
V = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(V)
RECEIPT = ".memory/candidate-batches/queue.json"
MAX_SLOTS = 3
MAX_RECEIPT_BYTES = 150_000
TASK = re.compile(r"SD-(?:00[1-9]|0[1-9][0-9]|10[0-2])")


def unique_json(raw):
    def pairs(rows):
        out = {}
        for key, value in rows:
            if key in out:
                raise ValueError("Duplicate JSON property")
            out[key] = value
        return out
    return json.loads(raw, object_pairs_hook=pairs)


def valid_inventory(base, payload):
    if (not isinstance(payload, dict) or set(payload) != {"schema", "reviewedBase", "slots"}
            or type(payload["schema"]) is not int or payload["schema"] != 1
            or payload["reviewedBase"] != base or not isinstance(payload["slots"], list)
            or not 1 <= len(payload["slots"]) <= MAX_SLOTS):
        raise ValueError("Invalid batch receipt")
    seen = set()
    for slot in payload["slots"]:
        if (not isinstance(slot, dict) or set(slot) != {"schema", "taskId", "reviewedBase", "changes"}
                or type(slot["schema"]) is not int or slot["schema"] != 1
                or slot["reviewedBase"] != base or not isinstance(slot["taskId"], str)
                or not TASK.fullmatch(slot["taskId"]) or slot["taskId"] in seen):
            raise ValueError("Invalid or duplicate slot")
        task = slot["taskId"]
        seen.add(task)
        V.task_present(base, task)
        changes = slot["changes"]
        if not isinstance(changes, dict) or not 1 <= len(changes) <= V.MAX_FILES:
            raise ValueError("Invalid slot inventory")
        for path, row in changes.items():
            if not V.permitted(path) or not isinstance(row, dict) or set(row) != {"before", "after"}:
                raise ValueError("Unreviewable slot path")
            before, after = V.entry(base, path), row["after"]
            if (before != row["before"] or not isinstance(after, dict) or set(after) != {"mode", "blob"}
                    or after["mode"] != (before["mode"] if before else "100644")
                    or not isinstance(after["blob"], str) or not V.SHA.fullmatch(after["blob"])
                    or (before and before == after) or (path in V.WORKFLOWS and before is None)):
                raise ValueError("Wrong reviewed file identity")
    return payload


def prepare(base, pairs):
    """Local draft only. Review each diff before publishing the receipt."""
    if not V.SHA.fullmatch(base):
        raise ValueError("Invalid reviewed base")
    payload = {"schema": 1, "reviewedBase": base,
               "slots": [V.prepare(task, base, candidate) for task, candidate in pairs]}
    valid_inventory(base, payload)
    if len(json.dumps(payload, indent=2).encode()) > MAX_RECEIPT_BYTES:
        raise ValueError("Oversized batch receipt")
    return payload


def read_receipt(receipt):
    if not V.SHA.fullmatch(receipt):
        raise ValueError("Invalid receipt commit")
    reviewed_base = V.parent(receipt)
    diff = V.git("diff-tree", "--no-commit-id", "-r", "--no-renames", "--name-status", "-z",
                 reviewed_base, receipt).split(b"\0")
    if diff not in ([b"A", RECEIPT.encode(), b""], [b"M", RECEIPT.encode(), b""]):
        raise ValueError("Only one batch receipt path may change")
    if V.entry(receipt, RECEIPT)["mode"] != "100644":
        raise ValueError("Invalid batch receipt mode")
    raw = V.git("show", receipt + ":" + RECEIPT)
    if len(raw) > MAX_RECEIPT_BYTES:
        raise ValueError("Oversized batch receipt")
    return valid_inventory(reviewed_base, unique_json(raw))


def slot_tasks(receipt):
    return [slot["taskId"] for slot in read_receipt(receipt)["slots"]]


def reconstruct(receipt, task, fetch_blob):
    payload = read_receipt(receipt)
    slot = next((item for item in payload["slots"] if item["taskId"] == task), None)
    if slot is None:
        raise ValueError("Task is not in this batch receipt")
    changes = slot["changes"]
    size = 0
    with tempfile.TemporaryDirectory() as temp:
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(temp) / "index"))
        V.git("read-tree", receipt, env=env)
        for path, row in sorted(changes.items()):
            # read_receipt already validates each row on the exact parent; also
            # assert that the only receipt change did not touch this source path.
            if V.entry(receipt, path) != row["before"]:
                raise ValueError("Receipt modified reviewed source")
            after = row["after"]
            raw = fetch_blob(after["blob"], V.MAX_BYTES - size)
            size += len(raw)
            if size > V.MAX_BYTES or b"\0" in raw:
                raise ValueError("Invalid reviewed source")
            raw.decode("utf-8")
            found = V.git("hash-object", "-w", "--stdin", data=raw).decode().strip()
            if found != after["blob"]:
                raise ValueError("Blob bytes do not match exact review")
            V.git("update-index", "--add", "--cacheinfo", after["mode"], found, path, env=env)
        tree = V.git("write-tree", env=env).decode().strip()
    candidate = V.canonical_commit(receipt, tree)
    if V.changes(receipt, candidate) != changes:
        raise ValueError("Reconstruction differs from exact slot inventory")
    return candidate, tree


def event_receipt():
    base = os.environ.get("GITHUB_SHA", "")
    if (not V.SHA.fullmatch(base) or os.environ.get("GITHUB_REF") != "refs/heads/main"
            or os.environ.get("GITHUB_EVENT_NAME") != "push"
            or V.git("rev-parse", "HEAD").decode().strip() != base
            or V.git("status", "--porcelain")):
        raise ValueError("Invalid exact receipt checkout/event")
    with open(os.environ["GITHUB_EVENT_PATH"]) as f:
        event = json.load(f)
    if event.get("before") != V.parent(base) or event.get("after") != base:
        raise ValueError("Not the exact receipt push")
    return base


def marker(task, base, candidate, tree):
    return f"Verified reviewed batch candidate {candidate} on {base} for {task} tree {tree}"


def main():
    if len(sys.argv) >= 5 and sys.argv[1] == "prepare":
        base, args = sys.argv[2], sys.argv[3:]
        if len(args) % 2 or not 2 <= len(args) <= 2 * MAX_SLOTS:
            raise ValueError("Expected one to three task/candidate pairs")
        print(json.dumps(prepare(base, list(zip(args[::2], args[1::2]))), indent=2))
    elif sys.argv[1:] == ["plan"]:
        base = event_receipt()
        tasks = slot_tasks(base)
        with open(os.environ["GITHUB_OUTPUT"], "a") as out:
            out.write("tasks=" + json.dumps(tasks, separators=(",", ":")) + "\n")
        print(f"Validated exact batch receipt {base} for {len(tasks)} candidate slots")
    elif sys.argv[1:] == ["verify"]:
        base = event_receipt()
        task = os.environ.get("BATCH_TASK", "")
        if not TASK.fullmatch(task):
            raise ValueError("Invalid matrix task")
        token = os.environ.pop("REVIEW_BLOB_TOKEN", "")
        candidate, tree = reconstruct(base, task, lambda blob, remaining: V.read_blob(blob, token, remaining))
        V.git("checkout", "--detach", candidate)
        if V.git("rev-parse", "HEAD").decode().strip() != candidate or V.git("status", "--porcelain"):
            raise ValueError("Candidate checkout failed")
        print(marker(task, base, candidate, tree))
        with open(os.environ["GITHUB_OUTPUT"], "a") as out:
            out.write(f"task={task}\ncandidate={candidate}\ntree={tree}\n")
    else:
        raise ValueError("Invalid invocation")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, KeyError, TypeError, AttributeError, subprocess.SubprocessError):
        print("Reviewed batch verification failed; no application checks were run.", file=sys.stderr)
        sys.exit(1)
