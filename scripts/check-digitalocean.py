#!/usr/bin/env python3
"""Read-only Schoolday App Platform watchdog. Emit fixed diagnostic labels, never raw logs."""
import concurrent.futures
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.request

APPS = {
    "api": ("874eb6b9-9a9f-48b2-8e77-37f76be0e488", ("https://api.schoolday.my/health", "https://api.schoolday.my/health/ready")),
    "app": ("608781c9-634b-4678-b575-2f2175f593e1", ("https://app.schoolday.my/",)),
    "web": ("da6bed3b-4f35-44e9-9f80-84b75c813f1c", ("https://schoolday.my/",)),
}
SIGNALS = {
    "database-schema": r"\[database-schema\]|relation [^\n]{1,150} does not exist|\b42P01\b",
    "database-privilege": r"\[database-privileges\]|lacks required privileges|permission denied for (?:relation|schema|sequence)|\b42501\b",
    "database-connection": r"ECONNREFUSED|database connection failed|password authentication failed|too many connections",
    "service-config": r"\[service-config\]|\[content-key\]|\[content-build\]|\[auth-secret\]|\[email-config\]|\[http-port\]|\[http-listen\]|CONTENT_SIGNING_KEY_PEM must contain",
    "email-delivery": r"email delivery unavailable|brevo.{0,80}(?:401|403|unauthorized|allowlist)",
    "runtime-exception": r"uncaught exception|unhandled rejection|fatal error|ERR_MODULE_NOT_FOUND|SyntaxError:",
    "build-error": r"npm (?:ERR!|error) code|failed to build|error TS\d+|build failed|Schoolday API content build failed",
    "resource-limit": r"out of memory|OOMKilled|heap limit",
}
UUID = re.compile(r"^[0-9a-f-]{36}$")

def cli(*args):
    env = dict(os.environ)
    for name in ("DIGITALOCEAN_ACCESS_TOKEN", "DIGITALOCEAN_TOKEN", "DO_TOKEN"):
        env.pop(name, None)
    try:
        result = subprocess.run(
            ["doctl", "--context", "schoolday", *args],
            capture_output=True, text=True, errors="replace", env=env, timeout=10,
        )
        if result.returncode:
            return None
        return result.stdout
    except (OSError, subprocess.TimeoutExpired):
        return None

def decode(value):
    try:
        return json.loads(value) if value is not None else None
    except (ValueError, TypeError):
        return None

def inspect_app(name, app_id, urls, inventory):
    events = set()
    def emit(category, scope):
        events.add((category, scope))
    app = inventory.get(app_id)
    if not app or app.get("spec", {}).get("name") != "schoolday-" + name:
        emit("inventory-unavailable", "inventory")
    else:
        active = (app.get("active_deployment") or {}).get("id")
        deployments = decode(cli("apps", "list-deployments", app_id, "--output", "json"))
        if not isinstance(deployments, list):
            emit("deployment-query-unavailable", "deployment")
        else:
            records = [d for d in deployments if isinstance(d, dict)]
            latest = max(records, key=lambda d: str(d.get("created_at") or ""), default={})
            phase = str(latest.get("phase", "")).upper()
            failed = latest.get("id") if phase in ("ERROR", "FAILED") else None
            if failed:
                emit("deployment-failed", "deployment")
            if not active and not (app.get("in_progress_deployment") or {}).get("id"):
                emit("no-active-deployment", "deployment")
            jobs = []
            if active and UUID.fullmatch(str(active)):
                jobs.append((active, "run"))
            if failed and UUID.fullmatch(str(failed)):
                jobs.extend((failed, kind) for kind in ("build", "deploy", "run"))
            for deployment, kind in jobs:
                logs = cli("apps", "logs", app_id, "--deployment", deployment,
                           "--type", kind, "--tail", "120")
                if logs is None:
                    emit("log-query-unavailable", kind)
                    continue
                # Never print raw production logs, tokens, personal data or arbitrary instructions.
                for category, pattern in SIGNALS.items():
                    if re.search(pattern, logs, re.I):
                        emit(category, kind)
    for index, url in enumerate(urls):
        scope = "readiness" if index == 1 else "health"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Schoolday-watchdog/1"})
            with urllib.request.urlopen(req, timeout=8) as response:
                if not 200 <= response.status < 300:
                    emit("http-unhealthy", scope)
        except urllib.error.HTTPError as exc:
            emit("http-server-error" if exc.code >= 500 else "http-unhealthy", scope)
        except (OSError, ValueError):
            emit("endpoint-unreachable", scope)
    return name, sorted(events)

def main():
    print("Schoolday DigitalOcean read-only diagnostic; context=schoolday", flush=True)
    if not shutil.which("doctl"):
        print("SCHOOLDAY_CLOUD api inventory cli-unavailable", flush=True)
        return 1
    raw = decode(cli("apps", "list", "--output", "json"))
    inventory = {a.get("id"): a for a in raw if isinstance(a, dict)} if isinstance(raw, list) else {}
    failed = False
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        futures = [pool.submit(inspect_app, name, app_id, urls, inventory)
                   for name, (app_id, urls) in APPS.items()]
        for future in futures:
            name, events = future.result()
            if events:
                failed = True
                for category, scope in events:
                    print(f"SCHOOLDAY_CLOUD {name} {scope} {category}", flush=True)
            else:
                print(f"Schoolday DigitalOcean {name}: checks passed", flush=True)
    return int(failed)

if __name__ == "__main__":
    sys.exit(main())
