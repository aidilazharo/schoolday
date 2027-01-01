#!/usr/bin/env python3
"""Fail-closed read-only inspection of one exact candidate slot, not integration."""
import argparse
import importlib.util
import json
from pathlib import Path
import re
import subprocess
import sys


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(path))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


B = load("batch_verify", "reviewed-candidate-batch.py")
C = load("legacy_check", "check-reviewed-candidate.py")
WORKFLOW = ".github/workflows/reviewed-candidate-batch.yml"
PLAN = "Exact batch plan"
PLAN_STEPS = {"Validate exact batch receipt and slot inventory", "Test reviewed batch transport"}


def identity(run, base, run_id):
    return (run.get("id") == run_id and run.get("path") == WORKFLOW
            and run.get("head_sha") == base and run.get("head_branch") == "main"
            and run.get("event") == "push" and run.get("display_title") == f"Reviewed batch {base}"
            and (run.get("head_repository") or {}).get("full_name") == C.REPO
            and type(run.get("run_attempt")) is int and run["run_attempt"] > 0)


def local_inventory(task, base, candidate):
    def local_blob(blob, remaining):
        if int(B.V.git("cat-file", "-s", blob)) > remaining:
            raise ValueError("Oversized local blob")
        return B.V.git("cat-file", "blob", blob)
    actual, tree = B.reconstruct(base, task, local_blob)
    if actual != candidate:
        raise ValueError("Not the exact reviewed slot")
    return B.slot_tasks(base), tree


def job_log(job_id):
    # Limit output to avoid accidental resource exhaustion; no raw log output.
    text = subprocess.run(["gh", "api", "--method", "GET",
                           f"repos/{C.REPO}/actions/jobs/{job_id}/logs"],
                          capture_output=True, text=True, check=True, timeout=60).stdout
    if len(text.encode()) > 8_000_000:
        raise ValueError("Oversized workflow log")
    return text


def steps_pass(job, required):
    if job.get("status") != "completed" or job.get("conclusion") != "success":
        return False
    steps = job.get("steps")
    if not isinstance(steps, list):
        return False
    for name in required:
        rows = [s for s in steps if s.get("name") == name]
        if len(rows) != 1 or rows[0].get("status") != "completed" or rows[0].get("conclusion") != "success":
            return False
    return True


def inspect(task, base, candidate, run_id, query=C.api, inventory=local_inventory, logs=job_log):
    if (not B.TASK.fullmatch(task) or not B.V.SHA.fullmatch(base)
            or not B.V.SHA.fullmatch(candidate) or base == candidate
            or type(run_id) is not int or run_id <= 0):
        return "invalid"
    if query("git/ref/heads/main")["object"]["sha"] != base:
        return "superseded"
    tasks, tree = inventory(task, base, candidate)
    if (not isinstance(tasks, list) or not 1 <= len(tasks) <= B.MAX_SLOTS
            or len(set(tasks)) != len(tasks) or task not in tasks
            or not all(B.TASK.fullmatch(t) for t in tasks) or not B.V.SHA.fullmatch(tree)):
        return "invalid"
    path = f"actions/runs/{run_id}"
    run = query(path)
    if not identity(run, base, run_id):
        return "invalid"
    if run.get("status") != "completed":
        return "pending"
    # The batch may fail because another independent slot failed. The plan and
    # EVERY required step of the selected slot still must pass. A cancelled,
    # skipped, stale or incomplete batch cannot provide evidence.
    if run.get("conclusion") not in ("success", "failure"):
        return "failed"
    attempt = run["run_attempt"]
    data = query(f"{path}/attempts/{attempt}/jobs?per_page=100")
    expected = {PLAN} | {f"{name} ({slot})" for slot in tasks for name in C.REQUIRED}
    jobs = data.get("jobs")
    if (not isinstance(jobs, list) or data.get("total_count") != len(expected)
            or len(jobs) != len(expected) or {j.get("name") for j in jobs} != expected):
        return "failed"
    if any(j.get("status") != "completed" for j in jobs):
        return "failed"
    if any(j.get("conclusion") not in ("success", "failure") for j in jobs):
        return "failed"
    by_name = {j["name"]: j for j in jobs}
    ids = [j.get("id") for j in jobs]
    if any(type(i) is not int or i <= 0 for i in ids) or len(set(ids)) != len(ids):
        return "failed"
    if not steps_pass(by_name[PLAN], PLAN_STEPS):
        return "failed"
    proof = B.marker(task, base, candidate, tree)
    for kind, required in C.REQUIRED.items():
        j = by_name[f"{kind} ({task})"]
        if not steps_pass(j, required | {C.VERIFIER} | C.EXTRA.get(task, {}).get(kind, set())):
            return "failed"
        # The verifier itself is pinned and runs before application code. A
        # missing, duplicate or mismatching exact candidate marker is rejected.
        markers = [line for line in logs(j["id"]).splitlines() if "Verified reviewed batch candidate " in line]
        if len(markers) != 1 or not re.fullmatch(r"(?:\d{4}-\d\d-\d\dT\S+ )?" + re.escape(proof), markers[0]):
            return "failed"
    current = query(path)
    if (not identity(current, base, run_id) or current["run_attempt"] != attempt
            or current.get("status") != "completed" or current.get("conclusion") != run.get("conclusion")):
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
    print("Reviewed batch slot CI: " + state + " (not main CI or integration permission)")
    sys.exit(0 if state == "passed" else 1)
