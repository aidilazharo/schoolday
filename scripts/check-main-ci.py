#!/usr/bin/env python3
"""Fail closed unless every required non-live CI job passed for exact current main."""
import argparse
import json
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REPO = "aidilazharo/schoolday"
REQUIRED = {
    "api-ci.yml": {"content"},
    "database-ci.yml": {"migrations"},
    "build-web.yml": {"web"},
    "build-native.yml": {"android", "ios"},
    "release-scheduler-ci.yml": {"test", "standalone-web"},
}
SHA = re.compile(r"[a-f0-9]{40}")


def command(*args):
    return subprocess.run(args, cwd=ROOT, text=True, capture_output=True,
                          timeout=30, check=True).stdout.strip()


def api(path):
    return json.loads(command("gh", "api", "--method", "GET", f"repos/{REPO}/{path}"))


def current_main(source, query=api):
    return query("git/ref/heads/main")["object"]["sha"] == source


def inspect(source, query=api):
    if not SHA.fullmatch(source) or not current_main(source, query):
        return "superseded", []
    pending = []
    failures = []
    for workflow, required_jobs in REQUIRED.items():
        data = query(f"actions/workflows/{workflow}/runs?branch=main&head_sha={source}&per_page=100")
        runs = data["workflow_runs"]
        if not isinstance(runs, list):
            raise ValueError("invalid workflow inventory")
        matching = [r for r in runs if r.get("head_sha") == source
                    and r.get("head_branch") == "main"
                    and r.get("event") in ("push", "workflow_dispatch")
                    and (r.get("head_repository") or {}).get("full_name") == REPO
                    and type(r.get("id")) is int and r["id"] > 0]
        if not matching:
            pending.append(workflow)
            continue
        latest = max(matching, key=lambda r: r["id"])
        if latest.get("status") != "completed":
            pending.append(workflow)
            continue
        if latest.get("conclusion") != "success":
            failures.append(workflow)
            continue
        jobs = query(f"actions/runs/{latest['id']}/jobs?filter=latest&per_page=100")["jobs"]
        if not isinstance(jobs, list):
            raise ValueError("invalid jobs")
        for name in required_jobs:
            rows = [j for j in jobs if j.get("name") == name]
            if len(rows) != 1 or rows[0].get("status") != "completed" or rows[0].get("conclusion") != "success":
                failures.append(workflow)
                break
    if not current_main(source, query):
        return "superseded", []
    if failures:
        return "failed", failures
    if pending:
        return "pending", pending
    return "passed", []


def wait_for_ci(source, seconds=0, *, check=inspect, clock=time.monotonic, sleep=time.sleep):
    deadline = clock() + seconds
    while True:
        state, workflows = check(source)
        if state == "passed":
            print("Schoolday main CI: PASS (API, database, web, native and release scheduler)", flush=True)
            return True
        print("Schoolday main CI:", state, ", ".join(workflows), flush=True)
        if state != "pending" or clock() >= deadline:
            return False
        sleep(min(30, max(0, deadline - clock())))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", required=True)
    parser.add_argument("--wait-seconds", type=int, default=0)
    args = parser.parse_args()
    if not 0 <= args.wait_seconds <= 1800 or not SHA.fullmatch(args.source):
        return 1
    try:
        if command("git", "rev-parse", "HEAD") != args.source:
            print("Schoolday main CI: checkout revision mismatch")
            return 1
        return 0 if wait_for_ci(args.source, args.wait_seconds) else 1
    except (OSError, ValueError, TypeError, AttributeError, KeyError, subprocess.SubprocessError):
        print("Schoolday main CI: verification unavailable; production release blocked")
        return 1


if __name__ == "__main__":
    sys.exit(main())
