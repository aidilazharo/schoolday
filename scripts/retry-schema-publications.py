#!/usr/bin/env python3
"""Retry only current-main publication jobs previously blocked by schema checks."""
import fcntl
import importlib.util
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO = "aidilazharo/schoolday"
WORKFLOWS = ("deploy-web.yml", "publish-android.yml", "publish-ios.yml")
SCHEMA_STEP = "Verify live production schema before release"
PREFLIGHT_STEP = "Verify live production schema before signing"


def command(*args):
    return subprocess.run(args, cwd=ROOT, text=True, capture_output=True, timeout=30, check=True).stdout.strip()


def current_main():
    head = command("git", "rev-parse", "HEAD")
    remote = command("git", "ls-remote", "origin", "refs/heads/main").split()
    if (not re.fullmatch(r"[a-f0-9]{40}", head) or not remote or remote[0] != head
            or command("git", "branch", "--show-current") != "main"
            or command("git", "status", "--porcelain")):
        raise ValueError("source verification failed")
    return head


def retry_candidate(runs, head, now):
    if not isinstance(runs, list):
        raise ValueError("invalid run list")
    matching = [r for r in runs if isinstance(r, dict) and r.get("head_sha") == head]
    if not matching or any(r.get("status") != "completed" for r in matching):
        return None
    latest = max(matching, key=lambda r: r.get("created_at", ""))
    if latest.get("conclusion") != "failure" or latest.get("run_attempt", 1) >= 3:
        return None
    if latest.get("run_attempt", 1) > 1:
        updated = datetime.fromisoformat(latest["updated_at"].replace("Z", "+00:00"))
        if (now - updated).total_seconds() < 900:
            return None
    identifier = latest.get("id")
    return identifier if type(identifier) is int and identifier > 0 else None


def schema_failed(jobs):
    return any(job.get("conclusion") == "failure" and any(
        (step.get("name") == SCHEMA_STEP
         or (job.get("name") == "schema-preflight" and step.get("name") == PREFLIGHT_STEP))
        and step.get("conclusion") == "failure"
        for step in job.get("steps", [])) for job in jobs)


def main():
    spec = importlib.util.spec_from_file_location("schema_gate", ROOT / "scripts/check-production-schema.py")
    gate = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(gate)
    head = current_main()
    if not gate.verify():
        print("Schoolday publication recovery: production schema not ready")
        return 1
    for workflow in WORKFLOWS:
        response = json.loads(command("gh", "api", f"repos/{REPO}/actions/workflows/{workflow}/runs?branch=main&head_sha={head}&per_page=30"))
        identifier = retry_candidate(response["workflow_runs"], head, datetime.now(timezone.utc))
        if identifier is None:
            continue
        jobs = json.loads(command("gh", "run", "view", str(identifier), "--repo", REPO, "--json", "jobs"))["jobs"]
        if not schema_failed(jobs):
            continue
        if current_main() != head or not gate.verify():
            return 1
        command("gh", "run", "rerun", str(identifier), "--repo", REPO, "--failed")
        print("Schoolday publication recovery: retried schema-blocked " + workflow)
    return 0


if __name__ == "__main__":
    try:
        fd = os.open(ROOT / ".git/schoolday-schema-retry.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "w") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            sys.exit(main())
    except BlockingIOError:
        sys.exit(0)
    except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError):
        print("Schoolday publication recovery: source, Actions access or retry unavailable; no unverified publication requested")
        sys.exit(1)
