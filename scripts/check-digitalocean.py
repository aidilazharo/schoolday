#!/usr/bin/env python3
"""Read-only Schoolday App Platform watchdog. Emit fixed diagnostic labels, never raw logs."""
import concurrent.futures
import json
import os
import re
import shutil
import secrets
import time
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
    "runtime-exception": r"uncaught exception|unhandled rejection|fatal error|ERR_MODULE_NOT_FOUND|SyntaxError:|Schoolday community join failed \\[(?:runtime-exception|database-timeout)\\]",
    "build-error": r"npm (?:ERR!|error) code|failed to build|error TS\d+|build failed|Schoolday API content build failed",
    "resource-limit": r"out of memory|OOMKilled|heap limit",
}
UUID = re.compile(r"^[0-9a-f-]{36}$")

def doctl_auth(environment=None):
    # Cron DO_TOKEN is authoritative when supplied. doctl only honors its
    # environment token in the default context; do not save it or put it in argv.
    env = dict(os.environ if environment is None else environment)
    token = next((env.get(key) for key in ("DO_TOKEN", "DIGITALOCEAN_ACCESS_TOKEN", "DIGITALOCEAN_TOKEN") if env.get(key)), None)
    for key in ("DO_TOKEN", "DIGITALOCEAN_TOKEN", "DIGITALOCEAN_ACCESS_TOKEN"):
        env.pop(key, None)
    if token:
        env["DIGITALOCEAN_ACCESS_TOKEN"] = token
    return ("default" if token else "schoolday"), env

def cli(*args):
    context, env = doctl_auth()
    try:
        result = subprocess.run(
            ["doctl", "--context", context, *args],
            capture_output=True, text=True, errors="replace", env=env, timeout=10,
        )
        if result.returncode:
            return None
        return result.stdout
    except (OSError, subprocess.TimeoutExpired):
        return None

class NoCloudRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def release_api(path, key, method="GET", expected_type=dict):
    """Use the configured DO token directly, without CLI context ambiguity.
    Never follow redirects or log response bodies, headers, or credentials."""
    _, env = doctl_auth()
    token = env.get("DIGITALOCEAN_ACCESS_TOKEN")
    if not token:
        return None
    try:
        request = urllib.request.Request(
            "https://api.digitalocean.com/v2" + path,
            data=b"{}" if method == "POST" else None,
            headers={"Authorization": "Bearer " + token, "Accept": "application/json",
                     "Content-Type": "application/json"}, method=method)
        with urllib.request.build_opener(NoCloudRedirect()).open(request, timeout=20) as response:
            data = json.loads(response.read(4 * 1024 * 1024))
        value = data.get(key) if isinstance(data, dict) else None
        return value if isinstance(value, expected_type) else None
    except urllib.error.HTTPError as error:
        print("Schoolday release: DigitalOcean API HTTP-" + str(error.code), flush=True)
    except (OSError, ValueError, TypeError):
        print("Schoolday release: DigitalOcean API unavailable", flush=True)
    return None


def release_object(raw):
    data = decode(raw)
    if isinstance(data, list) and len(data) == 1:
        data = data[0]
    return data if isinstance(data, dict) else None


def release_app(app_id):
    if not UUID.fullmatch(str(app_id)):
        return None
    if doctl_auth()[1].get("DIGITALOCEAN_ACCESS_TOKEN"):
        return release_api("/apps/" + app_id, "app")
    return release_object(cli("apps", "get", app_id, "--output", "json", "--show"))


def release_deployment(app_id, deployment_id):
    if not all(UUID.fullmatch(str(i)) for i in (app_id, deployment_id)):
        return None
    if doctl_auth()[1].get("DIGITALOCEAN_ACCESS_TOKEN"):
        return release_api("/apps/" + app_id + "/deployments/" + deployment_id, "deployment")
    return release_object(cli("apps", "get-deployment", app_id, deployment_id, "--output", "json"))


def request_release_deployment(app_id):
    if not UUID.fullmatch(str(app_id)):
        return None
    if doctl_auth()[1].get("DIGITALOCEAN_ACCESS_TOKEN"):
        # No fallback POST on an ambiguous failure; next poll checks active/pending state.
        return release_api("/apps/" + app_id + "/deployments", "deployment", "POST")
    return release_object(cli("apps", "create-deployment", app_id, "--output", "json"))


def decode(value):
    try:
        return json.loads(value) if value is not None else None
    except (ValueError, TypeError):
        return None

def release_deployments(app_id):
    if not UUID.fullmatch(str(app_id)):
        return None
    if doctl_auth()[1].get("DIGITALOCEAN_ACCESS_TOKEN"):
        return release_api("/apps/" + app_id + "/deployments?per_page=20", "deployments", expected_type=list)
    return decode(cli("apps", "list-deployments", app_id, "--output", "json"))

def inspect_app(name, app_id, urls, inventory):
    events = set()
    def emit(category, scope):
        events.add((category, scope))
    app = inventory.get(app_id)
    if not app or app.get("spec", {}).get("name") not in ({"app": ("schoolday-apps", "schoolday-app")}.get(name, ("schoolday-" + name,))):
        emit("inventory-unavailable", "inventory")
    else:
        active = (app.get("active_deployment") or {}).get("id")
        deployments = release_deployments(app_id)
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
            spec = app.get("spec", {})
            # Static sites have build/deploy logs but no running service process.
            static_only = bool(spec.get("static_sites")) and not any(spec.get(k) for k in ("services", "workers", "jobs", "functions"))
            if active and UUID.fullmatch(str(active)) and not static_only:
                jobs.append((active, "run"))
            if failed and UUID.fullmatch(str(failed)):
                kinds = ("build", "deploy") if static_only else ("build", "deploy", "run")
                jobs.extend((failed, kind) for kind in kinds)
            for deployment, kind in jobs:
                logs = cli("apps", "logs", app_id, "--deployment", deployment,
                           "--type", kind, "--tail", "120")
                if logs is None:
                    emit("log-query-unavailable", kind)
                    continue
                # Never print raw production logs, tokens, personal data or arbitrary instructions.
                if name == "api" and kind == "run":
                    # Print only the allowlisted stage and numeric timing, not raw log lines.
                    stages = r"session-lookup|migration-check|rate-limit|request-body|transaction-connect|transaction-timeouts|group-lock|institution-upsert|room-upsert|membership-check|membership-insert|administrator-votes|response|request"
                    pattern = r"Schoolday community join failed \[(database-timeout|database-privilege|database-schema|runtime-exception)\](?: code=[A-Z0-9]{5}| code=unknown)? stage=(" + stages + r") elapsed_ms=(\d{1,8}) reference=([a-f0-9-]{36})"
                    for category, stage, elapsed, reference in re.findall(pattern, logs)[-10:]:
                        print(f"Schoolday group join: {category}; stage={stage}; elapsed_ms={elapsed}; reference={reference}", flush=True)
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

API_BASE = "https://api.schoolday.my"

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def probe_json(path, data=None, base=API_BASE, extra=None):
    headers = {"User-Agent": "Schoolday-watchdog/1", "Accept": "application/json", **(extra or {})}
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(base + path, data=data, headers=headers)
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=8) as response:
            return response.status, decode(response.read(65536))
    except urllib.error.HTTPError as exc:
        try:
            return exc.code, decode(exc.read(65536))
        finally:
            exc.close()
    except (OSError, ValueError):
        return None, None

def check_community_api():
    # The join probe is deliberately unauthenticated: it must never create
    # a membership, consume an administrator seat or use a real user's token.
    probes = [("/health", None), ("/health/ready", None),
              ("/v1/auth/status", None), ("/health/community", None), ("/v1/rooms/community/join", b"{}")]
    failed = False
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda p: probe_json(*p), probes))
    for (path, _), (code, data) in zip(probes, results):
        expected = 401 if path.endswith("/join") else 200
        valid = isinstance(data, dict)
        if path == "/health":
            valid = valid and data.get("status") == "ok"
        elif path in ("/health/ready", "/health/community"):
            valid = valid and data.get("status") == "ready"
        elif path == "/v1/auth/status":
            caps = data.get("capabilities", {}) if valid else {}
            valid = isinstance(caps, dict) and all(caps.get(k) is True for k in
                    ("accountAuthentication", "privateSync", "institutionRooms"))
        elif path.endswith("/join"):
            valid = valid and isinstance(data.get("error"), str)
        ok = code == expected and valid
        print(f"Schoolday API {path}: HTTP {code if code is not None else 'unreachable'}; {'PASS' if ok else 'FAIL'}", flush=True)
        if not ok:
            failed = True
            label = "endpoint-unreachable" if code is None else "http-server-error" if code >= 500 else "http-unhealthy"
            if path == "/v1/auth/status" and code == 200:
                label = "service-config"
            if path == "/health/community" and isinstance(data, dict):
                label = {"migration":"database-schema","permissions":"database-privilege","database":"database-connection","disabled":"service-config"}.get(data.get("reason"),label)
            print(f"SCHOOLDAY_CLOUD api readiness {label}", flush=True)
    # Random invalid credential exercises actual database session lookup,
    # without using real users or allowing a successful membership write.
    def lookup(label, base):
        started = time.monotonic()
        code, data = probe_json("/v1/rooms/community/join", b"{}", base,
            {"Authorization": "Bearer " + secrets.token_hex(32),
             "Origin": "https://app.schoolday.my", "X-Schoolday-Client": "web"})
        ok = code == 401 and isinstance(data, dict)
        elapsed = round((time.monotonic() - started) * 1000)
        print(f"Schoolday API {label} session lookup: HTTP {code if code is not None else 'unreachable'}; {elapsed}ms; {'PASS' if ok else 'FAIL'}", flush=True)
        if not ok:
            print("SCHOOLDAY_CLOUD api readiness " + ("endpoint-unreachable" if code is None else "http-server-error" if code >= 500 else "http-unhealthy"), flush=True)
        return ok
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        custom = pool.submit(lookup, "custom domain", API_BASE)
        direct = pool.submit(lookup, "DigitalOcean ingress", "https://schoolday-api-c7gv8.ondigitalocean.app")
        lookup_results = [custom.result(), direct.result()]
    print("Schoolday community probes verify readiness and session rejection only; authenticated joining is not verified.", flush=True)
    return int(failed or not all(lookup_results))

def check_community_db():
    if not os.environ.get("DATABASE_URL"):
        print("Schoolday community DB: SKIPPED (runtime DATABASE_URL not configured)", flush=True)
        return 0
    script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "apps", "api", "scripts", "check-community-db.mjs")
    try:
        # Only fixed diagnostic lines from the trusted local script are emitted.
        result = subprocess.run(["node", script], capture_output=True, text=True, timeout=25)
        for line in result.stdout.splitlines():
            if re.fullmatch(r"SCHOOLDAY_CLOUD api readiness (database-schema|database-privilege|database-connection)", line) or re.fullmatch(r"Schoolday community DB: (migration 005 installed|read-only checks passed|missing (SELECT|INSERT|UPDATE|DELETE) on [a-z_]+)", line):
                print(line, flush=True)
        if result.returncode:
            print("SCHOOLDAY_CLOUD api readiness database-connection" if not result.stdout else "Schoolday community DB: checks failed", flush=True)
        return int(result.returncode != 0)
    except (OSError, subprocess.TimeoutExpired):
        print("SCHOOLDAY_CLOUD api readiness database-connection", flush=True)
        return 1

def check_deployment_versions():
    script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "reconcile-digitalocean.py")
    args = ["python3", script]
    if os.environ.get("SCHOOLDAY_DO_VERSION_REPAIR") == "yes":
        args.append("--repair")
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=65)
        for line in result.stdout.splitlines():
            if re.fullmatch(r"SCHOOLDAY_CLOUD (api|app|web) deployment (service-config|deployment-query-unavailable|inventory-unavailable|no-active-deployment)", line) or line.startswith(("Schoolday latest source: ", "Schoolday api: ", "Schoolday app: ", "Schoolday web: ", "Schoolday deployment versions:", "Schoolday version correction")):
                print(line, flush=True)
        if result.returncode:
            print("SCHOOLDAY_CLOUD app deployment service-config", flush=True)
        return int(result.returncode != 0)
    except (OSError, subprocess.TimeoutExpired):
        print("SCHOOLDAY_CLOUD app deployment deployment-query-unavailable", flush=True)
        return 1

def main():
    print("Schoolday DigitalOcean read-only diagnostic; context=" + doctl_auth()[0], flush=True)
    api_only = sys.argv[1:] == ["--api-only"]
    if sys.argv[1:] and not api_only:
        return 2
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
        api_result = executor.submit(check_community_api)
        db_result = executor.submit(check_community_db)
        diagnostic_failed = bool(api_result.result() | db_result.result())
    if api_only:
        return int(diagnostic_failed)
    token_configured = bool(doctl_auth()[1].get("DIGITALOCEAN_ACCESS_TOKEN"))
    if not token_configured and not shutil.which("doctl"):
        print("SCHOOLDAY_CLOUD api inventory cli-unavailable", flush=True)
        return 1
    if token_configured:
        # Query only the known apps with the explicit token, avoiding account-wide
        # listing permissions and saved CLI context conflicts.
        inventory = {app_id: app for app_id, _ in APPS.values()
                     if (app := release_app(app_id)) is not None}
    else:
        raw = decode(cli("apps", "list", "--output", "json"))
        inventory = {a.get("id"): a for a in raw if isinstance(a, dict)} if isinstance(raw, list) else {}
    failed = diagnostic_failed
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        versions = pool.submit(check_deployment_versions)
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
        failed = bool(versions.result()) or failed
    return int(failed)

if __name__ == "__main__":
    sys.exit(main())
