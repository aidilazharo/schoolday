"""Offline tests for fail-closed production schema retry policy."""
import importlib.util
import urllib.error
from pathlib import Path
from unittest.mock import patch
spec = importlib.util.spec_from_file_location("gate", Path(__file__).with_name("check-production-schema.py"))
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
def http(code):
    return urllib.error.HTTPError("https://api.schoolday.my/health/schema", code, "fixture", {}, None)
def check_failure(error, count):
    with patch.object(gate, "get_json", side_effect=error) as get:
        try:
            gate.get_with_retry("/health/schema", sleep=lambda _: None)
        except (OSError, ValueError):
            pass
        else:
            raise AssertionError("failed request accepted")
        assert get.call_count == count
with patch.object(gate, "get_json", side_effect=[http(504), http(503), {"status":"ready"}]) as get:
    assert gate.get_with_retry("/health/schema", sleep=lambda _: None) == {"status":"ready"}
    assert get.call_count == 3
check_failure(http(504), 3)
check_failure(http(401), 1)
check_failure(ValueError("bad json"), 1)
with patch.object(gate,"expected_plan",return_value="a"*64), patch.object(gate,"get_with_retry",side_effect=[{"status":"ready","schemaPlan":"b"*64},{"status":"ready","communityJoin":True},{"status":"ready"},{"mode":"production","capabilities":{"accountAuthentication":True},"serviceHealth":{"database":"ready","authentication":"ready","email":"configured"}}]):
    assert not gate.verify()
print("Production schema retry and fail-closed checks passed")

# Deployment lag must wait and then pass only on exact schema readiness.
ready={name:"PASS" for name in ("schema","community","readiness","auth")}
lag={**ready,"schema":"plan-mismatch"}
with patch.object(gate,"report"):
    ticks=iter([0,0])
    replies=iter([lag,ready])
    sleeps=[]
    assert gate.wait_for_gate(60,clock=lambda:next(ticks),sleep=sleeps.append,inspect=lambda:next(replies))
    assert sleeps==[30]
    assert not gate.wait_for_gate(0,clock=lambda:0,sleep=lambda _:None,inspect=lambda:lag)
    assert not gate.wait_for_gate(600,clock=lambda:0,sleep=lambda _: (_ for _ in ()).throw(AssertionError("auth failure retried")),inspect=lambda:{**ready,"auth":"HTTP-401"})
print("Bounded production rollout wait tests passed")
