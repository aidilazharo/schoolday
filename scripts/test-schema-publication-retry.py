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
