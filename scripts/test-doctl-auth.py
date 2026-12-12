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
