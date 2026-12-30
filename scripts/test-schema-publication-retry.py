"""Offline recovery policy tests: no network, credentials, or production writes."""
import importlib.util
from datetime import datetime, timezone
from pathlib import Path

spec = importlib.util.spec_from_file_location("retry", Path(__file__).with_name("retry-schema-publications.py"))
retry = importlib.util.module_from_spec(spec)
spec.loader.exec_module(retry)
head = "a" * 40
now = datetime(2026, 12, 14, tzinfo=timezone.utc)
base = {"id": 42, "head_sha": head, "status": "completed", "conclusion": "failure",
        "run_attempt": 1, "created_at": "2026-12-13T00:00:00Z", "updated_at": "2026-12-13T00:00:00Z"}
assert retry.retry_candidate([base], head, now) == 42
assert retry.retry_candidate([base], "b" * 40, now) is None
assert retry.retry_candidate([dict(base, conclusion="success")], head, now) is None
assert retry.retry_candidate([base, dict(base, status="in_progress")], head, now) is None
assert retry.retry_candidate([dict(base, run_attempt=3)], head, now) is None
assert retry.retry_candidate([dict(base, run_attempt=2, updated_at="2026-12-13T23:59:00Z")], head, now) is None
assert retry.schema_failed([{"conclusion": "failure", "steps": [{"name": retry.SCHEMA_STEP, "conclusion": "failure"}]}])
assert not retry.schema_failed([{"conclusion": "failure", "steps": [{"name": "Test Android", "conclusion": "failure"}]}])
# A pre-signing schema failure leaves signing and upload skipped.
early = {"name": "schema-preflight", "conclusion": "failure", "steps": [
    {"name": "Verify live production schema before signing", "conclusion": "failure"}]}
skipped = [{"name": name, "conclusion": "skipped", "steps": []} for name in ("build", "publish")]
assert retry.schema_failed([early, *skipped])
assert not retry.schema_failed([dict(early, steps=[{"name": "Verify current main before schema preflight", "conclusion": "failure"}]), *skipped])
assert not retry.schema_failed([dict(early, conclusion="skipped"), *skipped])
assert retry.retry_candidate([dict(base, head_sha="b" * 40)], head, now) is None
print("Schema publication retry policy passed")

# Exact-main CI may fail while the signed archive is already built. Recovery
# must prove the gate, not upload, failed, and that no upload was attempted.
ci_gate = "Verify full exact-main CI before release"
android_upload = "Publish internal testing only"
def before_upload(upload, job="publish", marker="Record successful android publication"):
    return {"name": job, "conclusion": "failure", "steps": [
        {"name": "Verify live production schema before release", "conclusion": "success"},
        {"name": ci_gate, "conclusion": "failure"},
        {"name": upload, "conclusion": "skipped"},
        {"name": marker, "conclusion": "skipped"},
    ]}

for workflow, job, step, marker in (
    ("publish-android.yml", "publish", android_upload, "Record successful android publication"),
    ("publish-ios.yml", "publish", "Upload to App Store Connect for TestFlight", "Record successful ios publication"),
    ("deploy-web.yml", "deploy", "Run actions/deploy-pages@v4", "Record successful web publication"),
):
    eligible = before_upload(step, job, marker)
    assert retry.ci_gate_failed_before_upload(workflow, [eligible])
    assert not retry.ci_gate_failed_before_upload(workflow, [dict(eligible, conclusion="success")])
    assert not retry.ci_gate_failed_before_upload(workflow, [eligible, {"name": "store-listing", "conclusion": "failure", "steps": []}])
    assert not retry.ci_gate_failed_before_upload(workflow, [dict(eligible, steps=eligible["steps"][:-1])])
    for result in ("success", "failure", "cancelled", None):
        attempted = dict(eligible, steps=[*eligible["steps"][:2], {"name": step, "conclusion": result}, eligible["steps"][3]])
        assert not retry.ci_gate_failed_before_upload(workflow, [attempted])
    assert not retry.ci_gate_failed_before_upload(workflow, [dict(eligible, steps=[*eligible["steps"], eligible["steps"][1]])])
    assert not retry.ci_gate_failed_before_upload(workflow, [dict(eligible, steps=[dict(eligible["steps"][0], conclusion="failure"), *eligible["steps"][1:]])])


# Simulate gate outcomes and a source moving between check and rerun.
from subprocess import CalledProcessError
from types import SimpleNamespace
calls = []
good = SimpleNamespace(verify=lambda: True)
bad = SimpleNamespace(verify=lambda: False)
def record(*args):
    calls.append(args)
    return ""
def failed_ci(*args):
    calls.append(args)
    raise CalledProcessError(1, args)
assert not retry.request_recovery(42, head, bad, main_source=lambda: head, run=record)
assert calls == []
assert not retry.request_recovery(42, head, good, main_source=lambda: "b" * 40, run=record)
assert calls == []
assert not retry.request_recovery(42, head, good, main_source=lambda: head, run=failed_ci)
assert len(calls) == 1 and "check-main-ci.py" in calls[0][1]
calls.clear()
moved = iter([head, "b" * 40])
assert not retry.request_recovery(42, head, good, main_source=lambda: next(moved), run=record)
assert len(calls) == 1
calls.clear()
assert retry.request_recovery(42, head, good, main_source=lambda: head, run=record)
assert calls[0][-2:] == ("--source", head)
assert calls[1] == ("gh", "run", "rerun", "42", "--repo", retry.REPO, "--failed")
print("Exact-main pre-upload CI recovery policy passed")

# A failed unsigned CI gate must not have started either build or upload.
for workflow, upload_job in (("deploy-web.yml","deploy"),("publish-android.yml","publish"),("publish-ios.yml","publish")):
    preflight={"name":"schema-preflight","conclusion":"failure","steps":[
        {"name":"Verify current main before schema preflight","conclusion":"success"},
        {"name":"Verify full exact-main CI before build","conclusion":"failure"},
        {"name":"Verify live production schema before signing","conclusion":"skipped"},
        {"name":"Verify current main after schema preflight","conclusion":"skipped"}]}
    build={"name":"build","conclusion":"skipped","steps":[]}
    upload={"name":upload_job,"conclusion":"skipped","steps":[]}
    assert retry.ci_gate_failed_before_upload(workflow,[preflight,build,upload])
    assert not retry.ci_gate_failed_before_upload(workflow,[preflight,dict(build,conclusion="success"),upload])
    assert not retry.ci_gate_failed_before_upload(workflow,[preflight,build,dict(upload,conclusion="failure")])
    assert not retry.ci_gate_failed_before_upload(workflow,[preflight,build])
    assert not retry.ci_gate_failed_before_upload(workflow,[dict(preflight,steps=preflight["steps"][:2]),build,upload])
    assert not retry.ci_gate_failed_before_upload(workflow,[dict(preflight,steps=[*preflight["steps"],preflight["steps"][1]]),build,upload])
    assert not retry.ci_gate_failed_before_upload(workflow,[dict(preflight,steps=[dict(preflight["steps"][0],conclusion="failure"),*preflight["steps"][1:]]),build,upload])
print("Unsigned exact-main CI preflight retry policy passed")
