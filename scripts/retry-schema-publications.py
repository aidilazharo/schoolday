#!/usr/bin/env python3
"""Retry only current-main publications blocked before upload by release gates."""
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
CI_STEP = "Verify full exact-main CI before release"
EARLY_CI_STEP = "Verify full exact-main CI before build"
UPLOAD_STEPS = {
    "publish-android.yml": ("publish", "Publish internal testing only", "Record successful android publication"),
    "publish-ios.yml": ("publish", "Upload to App Store Connect for TestFlight", "Record successful ios publication"),
    "deploy-web.yml": ("deploy", "Run actions/deploy-pages@v4", "Record successful web publication"),
}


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


def ci_gate_failed_before_upload(workflow, jobs):
    """Only retry a known pre-upload guard failure, never an attempted upload."""
    if workflow not in UPLOAD_STEPS or not isinstance(jobs, list):
        return False
    name, upload, marker = UPLOAD_STEPS[workflow]
    if any(not isinstance(job, dict) for job in jobs):
        return False
    failures = [job for job in jobs if job.get("conclusion") == "failure"]
    matching = [job for job in jobs if job.get("name") == name]
    # An unsigned preflight may fail while all expensive work is skipped.
    # Check unique job identities, strict step ordering and that neither
    # the build nor upload started. A second failure is not a safe retry.
    early = [job for job in jobs if job.get("name") == "schema-preflight"]
    builds = [job for job in jobs if job.get("name") == "build"]
    if len(failures) == 1 and len(early) == 1 and failures[0] is early[0]:
        if (len(builds) != 1 or builds[0].get("conclusion") != "skipped"
                or len(matching) != 1 or matching[0].get("conclusion") != "skipped"):
            return False
        steps = early[0].get("steps")
        if not isinstance(steps, list) or any(not isinstance(step, dict) for step in steps):
            return False
        expected = (("Verify current main before schema preflight", "success"),
                    (EARLY_CI_STEP, "failure"), (PREFLIGHT_STEP, "skipped"),
                    ("Verify current main after schema preflight", "skipped"))
        indices = []
        for target, conclusion in expected:
            found = [(i, step) for i, step in enumerate(steps) if step.get("name") == target]
            if len(found) != 1 or found[0][1].get("conclusion") != conclusion:
                return False
            indices.append(found[0][0])
        return indices == sorted(indices) and sum(step.get("conclusion") == "failure" for step in steps) == 1
    if len(failures) != 1 or len(matching) != 1 or failures[0] is not matching[0]:
        return False
    steps = matching[0].get("steps")
    if not isinstance(steps, list) or any(not isinstance(step, dict) for step in steps):
        return False
    expected = ((SCHEMA_STEP, "success"), (CI_STEP, "failure"),
                (upload, "skipped"), (marker, "skipped"))
    indices = []
    for target, conclusion in expected:
        found = [(i, step) for i, step in enumerate(steps) if step.get("name") == target]
        if len(found) != 1 or found[0][1].get("conclusion") != conclusion:
            return False
        indices.append(found[0][0])
    if indices != sorted(indices) or sum(step.get("conclusion") == "failure" for step in steps) != 1:
        return False
    return True


def request_recovery(identifier, head, gate, *, main_source=current_main, run=command):
    # Both gates and current source are checked again immediately before a
    # normal rerun. The publication workflow will independently verify both.
    if main_source() != head or not gate.verify():
        return False
    try:
        run(sys.executable, str(ROOT / "scripts/check-main-ci.py"), "--source", head)
    except subprocess.CalledProcessError:
        return False
    if main_source() != head:
        return False
    run("gh", "run", "rerun", str(identifier), "--repo", REPO, "--failed")
    return True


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
        schema_blocked = schema_failed(jobs)
        ci_blocked = ci_gate_failed_before_upload(workflow, jobs)
        if not (schema_blocked or ci_blocked):
            continue
        if not request_recovery(identifier, head, gate):
            print("Schoolday publication recovery: exact-main CI/schema not ready; no retry requested")
            return 1
        reason = "schema-blocked" if schema_blocked else "CI-blocked before upload"
        print("Schoolday publication recovery: retried " + reason + " " + workflow)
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
