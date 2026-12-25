#!/usr/bin/env python3
"""Read-only, fail-closed inspection of one reviewed candidate workflow run."""
import argparse
import importlib.util
from pathlib import Path
import json
import re
import subprocess
import sys

REPO = "aidilazharo/schoolday"
WORKFLOW = ".github/workflows/reviewed-candidate-checks.yml"
SHA = re.compile(r"[a-f0-9]{40}")
TASK = re.compile(r"SD-[0-9]{3,6}")
VERIFIER = "Verify exact reviewed candidate"
REQUIRED = {
    "api-content": {"API unit tests", "API build", "API App Platform build", "API production configuration validation without live services",
                    "API Worker dry-run build", "Test signalling regressions"},
    "database-migrations": {"Verify exact PostgreSQL migration mirror", "Check generated migrations and local upgrade paths",
                            "Validate PostgreSQL schema model", "Verify room history cache reconciliation", "Verify production migration policy",
                            "Verify PostgreSQL migrations and idempotency", "Test PostgreSQL account pilot with mock email delivery",
                            "Reconcile independently seeded SQLite and PostgreSQL fixtures", "Restore a disposable PostgreSQL backup and verify constraints"},
    "web-web": {"Web unit tests and build", "Browser responsive checks", "Verify chat history windows and deferred game bundle",
                "Verify private account features with a synthetic browser API", "Verify offline PWA launch in both hosting scopes"},
    "native-android": {"Android debug build and unit tests", "Exercise offline World checkpoint on an Android emulator",
                       "Compare bundled World with the staged files", "Check packaged Android debug pilot scope",
                       "Check Android release lint without signing", "Build and verify unsigned Android release pilot scope"},
    "native-ios": {"Select stable Xcode and verify iOS 27 SDK", "Verify selected SDK", "iOS simulator build and unit tests"},
    "scheduler-test": {"Release scheduling policy tests", "Exact-main CI and isolation policy tests", "Check native pilot release scope",
                       "Automatic candidate transport tests", "Reviewed candidate transport tests", "Backlog policy tests"},
    "scheduler-standalone-web": {"Build app with only its source directory"},
}
EXTRA = {
    "SD-039": {"web-web": {"Check controlled World cutover"},
               "native-android": {"Build opted-in Android cutover and test offline runtime"},
               "native-ios": {"Verify iOS cutover resource and offline runtime"}},
    "SD-046": {"database-migrations": {"Rehearse mapped SQLite import and transaction rollback"}},
    "SD-065": {"native-android": {"Verify system assistant navigation boundaries"}},
    "SD-092": {"web-web": {"Check reviewed offline World pack catalogue"}},
}


def api(path):
    response = subprocess.run(["gh", "api", "--method", "GET", f"repos/{REPO}/{path}"],
                              capture_output=True, text=True, check=True, timeout=30)
    return json.loads(response.stdout)


def identity(run, task, base, candidate, run_id):
    return (run.get("id") == run_id and run.get("path") == WORKFLOW
            and run.get("head_sha") == base and run.get("head_branch") == "main"
            and (run.get("event") == "workflow_dispatch" and run.get("display_title") == f"Reviewed candidate {task} {candidate}"
                 or run.get("event") == "push" and run.get("display_title") == f"Reviewed receipt {base}")
            and (run.get("head_repository") or {}).get("full_name") == REPO
            and type(run.get("run_attempt")) is int and run["run_attempt"] > 0)


def local_receipt_matches(task, base, candidate):
    # Reconstruct the deterministic candidate from exact reviewed base and local blobs.
    # Never accept a push-run title alone as proof of candidate identity.
    spec = importlib.util.spec_from_file_location("reviewed_verify", Path(__file__).with_name("verify-reviewed-candidate.py"))
    verifier = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(verifier)
    def local_blob(blob, remaining):
        if int(verifier.git("cat-file", "-s", blob)) > remaining:
            raise ValueError("Oversized local reviewed blob")
        return verifier.git("cat-file", "blob", blob)
    return verifier.reconstruct_receipt(base, local_blob) == (task, candidate)


def inspect(task, base, candidate, run_id, query=api, receipt_check=local_receipt_matches):
    if (not TASK.fullmatch(task) or not SHA.fullmatch(base) or not SHA.fullmatch(candidate)
            or base == candidate or type(run_id) is not int or run_id <= 0):
        return "invalid"
    if query("git/ref/heads/main")["object"]["sha"] != base:
        return "superseded"
    path = f"actions/runs/{run_id}"
    run = query(path)
    if not identity(run, task, base, candidate, run_id):
        return "invalid"
    if run.get("event") == "push" and not receipt_check(task, base, candidate):
        return "invalid"
    if run.get("status") != "completed":
        return "pending"
    if run.get("conclusion") != "success":
        return "failed"
    attempt = run["run_attempt"]
    inventory = query(f"{path}/attempts/{attempt}/jobs?per_page=100")
    jobs = inventory["jobs"]
    if not isinstance(jobs, list) or inventory.get("total_count") != len(REQUIRED) or len(jobs) != len(REQUIRED):
        return "failed"
    if {job.get("name") for job in jobs} != set(REQUIRED):
        return "failed"
    for job in jobs:
        name = job["name"]
        if job.get("status") != "completed" or job.get("conclusion") != "success":
            return "failed"
        steps = job.get("steps")
        if not isinstance(steps, list):
            return "failed"
        expected = REQUIRED[name] | {VERIFIER} | EXTRA.get(task, {}).get(name, set())
        for step in expected:
            matches = [s for s in steps if s.get("name") == step]
            if len(matches) != 1 or matches[0].get("status") != "completed" or matches[0].get("conclusion") != "success":
                return "failed"
    # Race with a retry or another worker's main push is not a receipt.
    current = query(path)
    if (not identity(current, task, base, candidate, run_id)
            or current["run_attempt"] != attempt or current.get("status") != "completed"
            or current.get("conclusion") != "success"):
        return "superseded"
    if query("git/ref/heads/main")["object"]["sha"] != base:
        return "superseded"
    return "passed"


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--task", required=True)
    parser.add_argument("--base", required=True)
    parser.add_argument("--candidate", required=True)
    parser.add_argument("--run-id", required=True, type=int)
    args = parser.parse_args()
    try:
        state = inspect(args.task, args.base, args.candidate, args.run_id)
    except (OSError, ValueError, TypeError, AttributeError, KeyError, subprocess.SubprocessError):
        state = "unavailable"
    print("Reviewed candidate CI: " + state + " (not main CI or release permission)")
    sys.exit(0 if state == "passed" else 1)
