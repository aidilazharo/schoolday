"""Offline test of credential selection: no real credentials or network."""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("watch", Path(__file__).with_name("check-digitalocean.py"))
watch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(watch)

for source, expected in [
    ({"DO_TOKEN": "fixture-cron", "DIGITALOCEAN_ACCESS_TOKEN": "fixture-old"}, "fixture-cron"),
    ({"DIGITALOCEAN_ACCESS_TOKEN": "fixture-standard"}, "fixture-standard"),
    ({"DIGITALOCEAN_TOKEN": "fixture-alias"}, "fixture-alias"),
]:
    context, env = watch.doctl_auth(source)
    assert context == "default"
    assert env["DIGITALOCEAN_ACCESS_TOKEN"] == expected
    assert "DO_TOKEN" not in env and "DIGITALOCEAN_TOKEN" not in env
assert watch.doctl_auth({}) == ("schoolday", {})
print("DigitalOcean credential selection passed")

# Verify exact endpoint routing and explicit-token behavior without a network call.
from unittest.mock import patch
app_id = "11111111-1111-1111-1111-111111111111"
deployment_id = "22222222-2222-2222-2222-222222222222"
with patch.object(watch, "doctl_auth", return_value=("default", {"DIGITALOCEAN_ACCESS_TOKEN": "fixture"})), patch.object(watch, "release_api", return_value={"id": app_id}) as api, patch.object(watch, "cli") as cli:
    assert watch.release_app(app_id) == {"id": app_id}
    api.assert_called_with("/apps/" + app_id, "app")
    watch.release_deployment(app_id, deployment_id)
    api.assert_called_with("/apps/" + app_id + "/deployments/" + deployment_id, "deployment")
    watch.request_release_deployment(app_id)
    api.assert_called_with("/apps/" + app_id + "/deployments", "deployment", "POST")
    assert watch.release_app("invalid") is None
    cli.assert_not_called()
print("DigitalOcean release API routing passed")

with patch.object(watch, "doctl_auth", return_value=("default", {"DIGITALOCEAN_ACCESS_TOKEN": "fixture"})), patch.object(watch, "release_api", return_value=[]) as api, patch.object(watch, "cli") as cli:
    assert watch.release_deployments(app_id) == []
    api.assert_called_with("/apps/" + app_id + "/deployments?per_page=20", "deployments", expected_type=list)
    cli.assert_not_called()
print("DigitalOcean deployment inventory routing passed")
