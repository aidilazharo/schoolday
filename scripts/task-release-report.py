#!/usr/bin/env python3
"""Read-only task-to-publication-marker reconciliation, not release approval."""
import argparse
import json
import re
import subprocess

SHA = re.compile(r"[0-9a-f]{40}")
TASK = re.compile(r"SD-[0-9]{3}")
MARKER = re.compile(r"refs/tags/schoolday-published/(web|android|ios)/v([0-9]+\.[0-9]+\.[0-9]+)/([0-9a-f]{40})")


def git(*args):
    return subprocess.run(["git", "--no-replace-objects", *args], check=True,
                          capture_output=True, text=True).stdout.strip()


def ancestor(old, new):
    result = subprocess.run(["git", "--no-replace-objects", "merge-base",
                             "--is-ancestor", old, new], capture_output=True)
    if result.returncode not in (0, 1):
        raise ValueError("Unable to establish Git ancestry")
    return result.returncode == 0


def commit(value):
    if not isinstance(value, str) or not SHA.fullmatch(value):
        return False
    result = subprocess.run(["git", "--no-replace-objects", "cat-file", "-t", value],
                            capture_output=True, text=True)
    return result.returncode == 0 and result.stdout.strip() == "commit"


def report(source):
    if not commit(source) or git("rev-parse", "--is-shallow-repository") == "true":
        raise ValueError("Exact source commit and full history required")
    tracker = json.loads(git("show", source + ":.memory/implementation-backlog.json"))
    tasks = tracker["tasks"]
    ids = [task["id"] for task in tasks]
    if len(set(ids)) != len(ids) or any(not TASK.fullmatch(i) for i in ids):
        raise ValueError("Invalid task inventory")

    markers, ignored = {}, 0
    merged = set(git("for-each-ref", "--merged=" + source, "--format=%(refname)",
                     "refs/tags/schoolday-published/").splitlines())
    for line in git("for-each-ref", "--format=%(refname)%09%(objecttype)%09%(objectname)",
                    "refs/tags/schoolday-published/").splitlines():
        name, kind, sha = line.split("\t")
        match = MARKER.fullmatch(name)
        if not match or kind != "commit" or sha != match[3] or name not in merged:
            ignored += 1
            continue
        markers[name] = {"platform": match[1], "version": match[2], "source": sha,
                         "ref": name.removeprefix("refs/tags/")}

    # Never infer a task's integration from ticket text, a draft or its study
    # base. Even a valid latestTaskCommit is only source inclusion evidence.
    rows, included, history = [], {}, {}
    for task in tasks:
        execution = task.get("execution") or {}
        task_commit = execution.get("latestTaskCommit")
        state = "missing_commit"
        matching = []
        if task_commit is not None:
            if not commit(task_commit):
                state = "unavailable_or_invalid_commit"
            elif not ancestor(task_commit, source):
                state = "not_in_source_history"
            else:
                state = "in_source_history"
                if task_commit not in included:
                    names = git("for-each-ref", "--contains=" + task_commit, "--format=%(refname)",
                                "refs/tags/schoolday-published/").splitlines()
                    included[task_commit] = [markers[name] for name in names if name in markers]
                matching = included[task_commit]
        # Historical tracker entries often mention several source and
        # candidate commits. Expose only exact ancestors as review leads,
        # never silently promote a SHA from prose to latestTaskCommit.
        candidates = []
        if state != "in_source_history":
            values = set()
            for item in task.get("evidence", []):
                if isinstance(item, str):
                    values.update(re.findall(r"(?<![0-9a-f])[0-9a-f]{40}(?![0-9a-f])", item))
            for value in sorted(values):
                if value not in history:
                    history[value] = commit(value) and ancestor(value, source)
                if history[value]:
                    candidates.append(value)
        rows.append({"id": task["id"], "developmentStatus": task.get("implementationStatus"),
                     "taskCommit": task_commit if isinstance(task_commit, str) and SHA.fullmatch(task_commit) else None,
                     "sourceEvidence": state, "historicalEvidenceCandidates": candidates,
                     "includedInPublicationMarkers": [m for m in matching]})

    return {"schema": 1, "source": source, "readOnly": True,
            "scope": "Local Git publication markers; ancestry only, not proof of current production, store approval or task completion.",
            "validMarkers": len(markers), "ignoredMarkers": ignored, "tasks": rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, help="Exact full main source SHA")
    args = parser.parse_args()
    try:
        print(json.dumps(report(args.source), indent=2))
    except (ValueError, KeyError, TypeError, subprocess.CalledProcessError):
        raise SystemExit("Cannot verify exact task/publication-marker history")


if __name__ == "__main__":
    main()
