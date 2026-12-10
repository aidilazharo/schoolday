#!/usr/bin/env python3
"""Request API before web-app deployment, only after verified database migration."""
import fcntl
import importlib.util
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
do = load("reconcile", "reconcile-digitalocean.py")
schema = load("schema_gate", "check-production-schema.py")

def autodeploy_disabled(component):
    # doctl uses godo's GitHubSourceSpec DeployOnPush bool with json omitempty.
    # A verified GitHub component with no deploy_on_push field represents false.
    # Explicit true, null, strings or malformed source data are never accepted.
    github = component.get("github") if isinstance(component, dict) else None
    return isinstance(github, dict) and github.get("deploy_on_push", False) is False

def main():
    head = do.git("rev-parse", "HEAD")
    def current():
        remote = do.git("ls-remote", "origin", "refs/heads/main")
        return bool(head and do.SHA.fullmatch(head) and remote and remote.split() and remote.split()[0] == head
                    and do.git("branch", "--show-current") == "main"
                    and do.git("status", "--porcelain") == "")
    if not current():
        print("Schoolday release: clean synchronized main required")
        return 1
    # An operator must turn off direct Autodeploy, which bypasses this gate.
    items = {}
    for kind in ("api", "app"):
        app_id = do.watch.APPS[kind][0]
        app = do.read_app(app_id)
        component = do.source_component((app or {}).get("spec"), kind)
        if not app:
            print(f"Schoolday release: {kind} app inventory unavailable; check doctl context")
            return 1
        if not component:
            print(f"Schoolday release: {kind} repository, branch or source directory unverified")
            return 1
        if not autodeploy_disabled(component):
            print(f"Schoolday release: {kind} Autodeploy enabled or invalid; disable in DigitalOcean")
            return 1
        print(f"Schoolday release: {kind} source verified; Autodeploy off")
        items[kind] = (app_id, app, component)
    result = subprocess.run(["node", str(ROOT / "apps/api/scripts/production-db.mjs"), "verify"], timeout=60)
    if result.returncode:
        print("Schoolday release: database verification failed; no deployment requested")
        return 1
    for kind in ("api", "app"):
        app_id, app, component = items[kind]
        fresh = do.read_app(app_id)
        if not fresh or fresh.get("spec") != app.get("spec") or not current():
            print("Schoolday release: source or configuration changed; retry")
            return 1
        if (fresh.get("in_progress_deployment") or {}).get("id"):
            print(f"Schoolday release: {kind} deployment in progress; no duplicate requested")
            return 0
        active = (fresh.get("active_deployment") or {}).get("id")
        deployed = do.obj(do.watch.cli("apps", "get-deployment", app_id, active, "--output", "json")) if active and do.watch.UUID.fullmatch(active) else None
        if not deployed or deployed.get("phase") != "ACTIVE":
            print(f"Schoolday release: {kind} active source cannot be verified")
            return 1
        sha = do.deployment_commit(deployed, component)
        if not sha:
            return 1
        if sha == head:
            if kind == "api" and not schema.verify():
                print("Schoolday release: API schema/community readiness failed; app not deployed")
                return 1
            continue
        # doctl pulls current main; verify the actual deployment hash on the next run.
        if not current():
            return 1
        response = do.watch.cli("apps", "create-deployment", app_id, "--output", "json")
        if response is None:
            print(f"Schoolday release: {kind} deployment request failed or unconfirmed")
            return 1
        print(f"Schoolday release: {kind} deployment requested; verify active commit before continuing")
        return 0
    print("Schoolday release: API and web app active at verified source")
    return 0

if __name__ == "__main__":
    try:
        fd = os.open(ROOT / ".git/schoolday-schema-deploy.lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "w") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            sys.exit(main())
    except (OSError, ValueError, subprocess.SubprocessError):
        print("Schoolday release: lock or verification unavailable; no further deployment requested")
        sys.exit(1)
