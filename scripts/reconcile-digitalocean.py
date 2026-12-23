#!/usr/bin/env python3
"""Inspect active Schoolday deployment commits; repair only the web app version metadata."""
import argparse
import copy
import fcntl
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from importlib.machinery import SourceFileLoader

watch = SourceFileLoader("schoolday_cloud_watch", str(Path(__file__).with_name("check-digitalocean.py"))).load_module()
ROOT = Path(__file__).resolve().parents[1]
BASE = "d99a6aafc6a71a00fee199893964148ea863985c"
SHA = re.compile(r"^[a-f0-9]{40}$")
REPO = "aidilazharo/schoolday"
EXPECTED = {"api": (("schoolday-api",), "apps/api"), "app": (("schoolday-app", "schoolday-apps"), "apps/app"), "web": (("schoolday-web",), "apps/web")}

def git(*args):
    try:
        result = subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True, text=True, timeout=8)
        return result.stdout.strip() if result.returncode == 0 else None
    except (OSError, subprocess.TimeoutExpired):
        return None

def version(sha):
    if not sha or not SHA.fullmatch(sha):
        return None
    # Count only commits on the local main first-parent chain, never a side branch.
    history = git("rev-list", "--first-parent", BASE + "..refs/remotes/origin/main")
    if not history:
        return None
    commits = history.splitlines()
    if sha not in commits:
        return None
    return "0.0." + str(len(commits) - commits.index(sha))

def obj(raw):
    value = watch.decode(raw)
    if isinstance(value, list) and len(value) == 1:
        value = value[0]
    return value if isinstance(value, dict) else None

def source_component(spec, kind):
    expected_names, directory = EXPECTED[kind]
    if not isinstance(spec, dict) or spec.get("name") not in expected_names:
        return None
    components = [c for key in ("services", "static_sites", "workers", "jobs", "functions") for c in spec.get(key, []) if isinstance(c, dict)]
    matches = [c for c in components if c.get("source_dir", "").strip("/") == directory and c.get("github", {}).get("repo") == REPO and c.get("github", {}).get("branch") == "main"]
    return matches[0] if len(matches) == 1 else None

def deployment_commit(deployment, component):
    rows = [c for key in ("services", "static_sites", "workers", "jobs", "functions") for c in deployment.get(key, []) if isinstance(c, dict) and c.get("name") == component.get("name")]
    if len(rows) != 1:
        return None
    sha = rows[0].get("source_commit_hash")
    return sha if isinstance(sha, str) and SHA.fullmatch(sha) else None

def env_value(spec, component, key):
    for envs in (component.get("envs", []), spec.get("envs", [])):
        for entry in envs:
            if entry.get("key") == key:
                return entry.get("value")
    return None

def set_env(component, key, value):
    envs = component.setdefault("envs", [])
    old = [e for e in envs if e.get("key") == key]
    # These three allowlisted metadata keys are public Vite build inputs.
    # Replace a mistakenly encrypted version value without touching other secrets.
    if key not in {"VITE_SCHOOLDAY_VERSION", "VITE_SCHOOLDAY_VERSION_COMMIT", "VITE_SCHOOLDAY_SOURCE_COMMIT"} or len(old) > 1:
        raise ValueError("unsafe environment entry")
    envs[:] = [e for e in envs if e.get("key") != key]
    envs.append({"key": key, "value": value, "scope": "BUILD_TIME", "type": "GENERAL"})

def read_app(app_id):
    return watch.release_app(app_id)

def inspect(kind, app_id, repair, target):
    def fail(label="deployment-query-unavailable"):
        print(f"SCHOOLDAY_CLOUD {kind} deployment {label}", flush=True)
        return 1
    app = read_app(app_id)
    if not app:
        return fail("inventory-unavailable")
    spec = app.get("spec")
    component = source_component(spec, kind)
    if not component:
        print(f"Schoolday {kind}: unexpected app name or source; no changes", flush=True)
        return fail("inventory-unavailable")
    active = (app.get("active_deployment") or {}).get("id")
    pending = (app.get("in_progress_deployment") or {}).get("id")
    if not active or not watch.UUID.fullmatch(str(active)):
        return fail("no-active-deployment")
    deployed = watch.release_deployment(app_id, active)
    if not deployed or deployed.get("phase") != "ACTIVE":
        return fail()
    active_spec = deployed.get("spec")
    active_component = source_component(active_spec, kind)
    if not active_component:
        return fail()
    sha = deployment_commit(deployed, active_component)
    number = version(sha)
    if not number:
        print(f"Schoolday {kind}: active source version cannot be verified from local main history", flush=True)
        return fail()
    current = sha == target
    print(f"Schoolday {kind}: active {number} ({sha[:12]}); {'current' if current else 'behind main'}; deployment {'in progress' if pending else 'idle'}", flush=True)
    if kind != "app":
        return 0 if current or pending else fail("service-config")
    configured = env_value(active_spec, active_component, "VITE_SCHOOLDAY_VERSION")
    desired = env_value(spec, component, "VITE_SCHOOLDAY_VERSION")
    expected_sha = env_value(active_spec, active_component, "VITE_SCHOOLDAY_VERSION_COMMIT")
    binding = env_value(active_spec, active_component, "VITE_SCHOOLDAY_SOURCE_COMMIT")
    if configured == number and desired == number and expected_sha == sha and binding == "${_self.COMMIT_HASH}":
        print("Schoolday app: active web version configuration matches source", flush=True)
        return 0 if current or pending else fail("service-config")
    print("Schoolday app: version configuration mismatch", flush=True)
    if not repair or pending:
        return fail("service-config")
    # Only correct an already deployed current commit. Do not label older code
    # as latest or roll forward API/schema changes from a diagnostic task.
    if not current:
        print("Schoolday app: repair deferred until latest source deployment is active", flush=True)
        return fail("service-config")
    # Preserve the current desired spec, not the historic deployment spec.
    # The fresh read below protects against a concurrent configuration change.
    fresh = read_app(app_id)
    if not fresh or fresh.get("spec") != spec or (fresh.get("active_deployment") or {}).get("id") != active or (fresh.get("in_progress_deployment") or {}).get("id"):
        return fail("service-config")
    updated = copy.deepcopy(spec)
    try:
        selected = source_component(updated, kind)
        set_env(selected, "VITE_SCHOOLDAY_VERSION", number)
        set_env(selected, "VITE_SCHOOLDAY_VERSION_COMMIT", sha)
        set_env(selected, "VITE_SCHOOLDAY_SOURCE_COMMIT", "${_self.COMMIT_HASH}")
    except (TypeError, ValueError):
        return fail("service-config")
    # Refuse to round-trip a redacted unrelated secret.
    def has_redacted(value):
        if isinstance(value, dict):
            if value.get("type") == "SECRET":
                secret = value.get("value")
                if not isinstance(secret, str) or not secret or re.fullmatch(r"[*•]+|<redacted>|REDACTED", secret, re.I):
                    return True
            return any(has_redacted(v) for v in value.values())
        if isinstance(value, list):
            return any(has_redacted(v) for v in value)
        return False
    if has_redacted(updated):
        print("Schoolday app: unrelated secret is redacted; version correction deferred", flush=True)
        return fail("service-config")
    # doctl accepts JSON via stdin. The complete spec stays in memory and
    # stdout/stderr are never printed; unrelated secret values are unchanged.
    if not isinstance(component.get("github"), dict) or component["github"].get("deploy_on_push", False) is not False:
        return fail("service-config")
    try:
        if subprocess.run([sys.executable, str(ROOT / "scripts/check-main-ci.py"), "--source", target],
                          timeout=240).returncode:
            return fail("service-config")
        if git("ls-remote", "origin", "refs/heads/main").split()[0] != target:
            return fail("service-config")
    except (OSError, AttributeError, IndexError, subprocess.SubprocessError):
        return fail("service-config")
    context, env = watch.doctl_auth()
    try:
        result = subprocess.run(["doctl", "--context", context, "apps", "update", app_id, "--spec", "-", "--output", "json"], input=json.dumps(updated), capture_output=True, text=True, env=env, timeout=20)
        if result.returncode:
            print("Schoolday app: doctl update rejected; verify app:update permission and app spec", flush=True)
            return fail("service-config")
    except (OSError, subprocess.TimeoutExpired):
        return fail("service-config")
    print(f"Schoolday app: requested version correction to {number}; verify active deployment on next check", flush=True)
    return 0

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repair", action="store_true")
    args = parser.parse_args()
    target = git("rev-parse", "refs/remotes/origin/main")
    remote = git("ls-remote", "origin", "refs/heads/main")
    if not target or not SHA.fullmatch(target) or not remote or remote.split()[0] != target or not version(target):
        print("Schoolday deployment versions: synchronized full main checkout required; no changes", flush=True)
        return 1
    print("Schoolday latest source: " + version(target), flush=True)
    # Separate lock prevents concurrent version spec edits; no state secrets.
    if args.repair:
        lock_path = ROOT / ".git" / "schoolday-do-version.lock"
        try:
            fd = os.open(lock_path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
            lock = os.fdopen(fd, "w")
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except (OSError, BlockingIOError):
            print("Schoolday version correction already running or lock unavailable", flush=True)
            return 1
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = [pool.submit(inspect, kind, item[0], args.repair, target) for kind, item in watch.APPS.items()]
        return int(any([f.result() for f in futures]))

if __name__ == "__main__":
    sys.exit(main())
