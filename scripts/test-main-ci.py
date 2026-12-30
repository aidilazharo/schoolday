"""Offline exact-main CI and deployment isolation regression tests."""
import copy
import importlib.util
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent

def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, ROOT / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

gate = load("gate", "check-main-ci.py")
iso = load("isolation", "check-release-isolation.py")
deployment = load("deployment", "deploy-migrated.py")
WorldEmulatorReadiness = load("world_emulator_readiness", "test-world-emulator-readiness.py").WorldEmulatorReadiness
source = "a" * 40
other = "b" * 40

class ReleaseChecks(unittest.TestCase):
    def setUp(self):
        self.main = source
        self.runs = {}
        self.jobs = {}
        for i, (workflow, names) in enumerate(gate.REQUIRED.items(), 1):
            self.runs[workflow] = [dict(id=i, status="completed", conclusion="success",
                head_sha=source, head_branch="main", event="push",
                head_repository={"full_name":gate.REPO})]
            self.jobs[i] = [dict(name=name,status="completed",conclusion="success") for name in names]

    def query(self, path):
        if path=="git/ref/heads/main":
            return {"object":{"sha":self.main}}
        if path.startswith("actions/workflows/"):
            return {"workflow_runs":self.runs[path.split("/")[2]]}
        if path.startswith("actions/runs/"):
            return {"jobs":self.jobs[int(path.split("/")[2])]}
        raise AssertionError(path)

    def state(self):
        return gate.inspect(source, self.query)

    def test_all_required_jobs_pass(self):
        self.assertEqual(self.state(), ("passed", []))

    def test_missing_old_wrong_branch_fork_or_non_push_never_passes(self):
        for key,value in [("head_sha",other),("head_branch","other"),
                          ("head_repository",{"full_name":"fork/schoolday"}),("event","pull_request")]:
            with self.subTest(key=key):
                old=self.runs["api-ci.yml"][0].copy()
                self.runs["api-ci.yml"][0][key]=value
                self.assertEqual(self.state(), ("pending",["api-ci.yml"]))
                self.runs["api-ci.yml"]=[old]
        self.runs["api-ci.yml"]=[]
        self.assertEqual(self.state(), ("pending",["api-ci.yml"]))

    def test_latest_red_or_running_never_hidden_by_old_success(self):
        current=self.runs["api-ci.yml"][0].copy()
        self.runs["api-ci.yml"].append(dict(current,id=99,conclusion="failure"))
        self.assertEqual(self.state(), ("failed",["api-ci.yml"]))
        self.runs["api-ci.yml"][-1]["status"]="in_progress"
        self.assertEqual(self.state(), ("pending",["api-ci.yml"]))

    def test_skipped_or_missing_required_job_blocks(self):
        native=self.runs["build-native.yml"][0]["id"]
        self.jobs[native][0]["conclusion"]="skipped"
        self.assertEqual(self.state(), ("failed",["build-native.yml"]))
        self.jobs[native]=[]
        self.assertEqual(self.state(), ("failed",["build-native.yml"]))

    def test_main_moving_during_check_fails(self):
        def query(path):
            value=self.query(path)
            if path.startswith("actions/runs/"):
                self.main=other
            return value
        self.assertEqual(gate.inspect(source,query),("superseded",[]))

    def test_wait_bounded_and_fails_fast_on_failure(self):
        with patch("builtins.print"):
            states=iter([("pending",["api-ci.yml"]),("passed",[])])
            self.assertTrue(gate.wait_for_ci(source,60,check=lambda _:next(states),clock=lambda:0,sleep=lambda _:None))
            self.assertFalse(gate.wait_for_ci(source,0,check=lambda _:("pending",[]),clock=lambda:0))
            self.assertFalse(gate.wait_for_ci(source,60,check=lambda _:("failed",["api-ci.yml"]),sleep=lambda _:self.fail("slept on failure")))

    def test_production_api_deployment_refuses_before_database_or_cloud_calls(self):
        def git(*args):
            return {("rev-parse","HEAD"):source,("ls-remote","origin","refs/heads/main"):source+" refs/heads/main",
                ("branch","--show-current"):"main",("status","--porcelain"):""}[args]
        with patch.object(deployment.do,"git",side_effect=git),patch.object(deployment,"ci_ready",return_value=False),patch.object(deployment.subprocess,"run") as db,patch.object(deployment.do.watch,"release_app") as cloud:
            self.assertEqual(deployment.main(),1)
            db.assert_not_called()
            cloud.assert_not_called()

    def test_publication_workflows_gate_actual_external_publish(self):
        workflows=ROOT.parent/".github/workflows"
        for file,step in [("deploy-web.yml","uses: actions/deploy-pages@v4"),
                          ("publish-android.yml","name: Publish internal testing only"),
                          ("publish-ios.yml","name: Upload to App Store Connect for TestFlight")]:
            with self.subTest(workflow=file):
                text=(workflows/file).read_text()
                self.assertLess(text.index("name: Verify full exact-main CI before release"),text.index(step))
                self.assertIn("actions: read",text)
        numbered=(workflows/"publish-release.yml").read_text()
        assert "deploy-web.yml/runs?head_sha=$SHA" in numbered and 'select(.name == "deploy" and .conclusion == "success")' in numbered
        api=(workflows/"api-ci.yml").read_text()
        self.assertIn("push:\n    branches: [main]",api)
        self.assertIn("workflow_dispatch:",api)

    def test_all_publication_builds_require_exact_ci_preflight(self):
        workflows = ROOT.parent / ".github/workflows"
        for file in ("publish-android.yml", "publish-ios.yml", "deploy-web.yml"):
            with self.subTest(file=file):
                text=(workflows/file).read_text()
                preflight=text.split("  schema-preflight:\n",1)[1].split("  build:\n",1)[0]
                build=text.split("  build:\n",1)[1].split("  "+("deploy" if file=="deploy-web.yml" else "publish")+":\n",1)[0]
                self.assertIn("actions: read",preflight)
                self.assertIn("timeout-minutes: 65",preflight)
                self.assertNotIn("secrets.",preflight)
                self.assertIn("name: Verify full exact-main CI before build",preflight)
                self.assertIn('python3 scripts/check-main-ci.py --source "$GITHUB_SHA" --wait-seconds 3600',preflight)
                self.assertIn("needs: [check, schema-preflight]",build)
                self.assertIn("needs.schema-preflight.result == 'success'",build)
                self.assertLess(preflight.index("Verify full exact-main CI before build"),preflight.index("Verify current main after schema preflight"))
    def test_mobile_signing_requires_early_schema_preflight(self):
        workflows = ROOT.parent / ".github/workflows"
        for platform in ("android", "ios"):
            with self.subTest(platform=platform):
                text = (workflows / f"publish-{platform}.yml").read_text()
                preflight = text.split("  schema-preflight:\n", 1)[1].split("  build:\n", 1)[0]
                build = text.split("  build:\n", 1)[1].split("  publish:\n", 1)[0]
                publish = text.split("  publish:\n", 1)[1].split("  store-listing:\n", 1)[0]
                listing = text.split("  store-listing:\n", 1)[1].split("  report:\n", 1)[0]
                report = text.split("  report:\n", 1)[1]
                self.assertIn("needs: check", preflight)
                self.assertIn("if: needs.check.outputs.changed == 'true'", preflight)
                self.assertIn("runs-on: ubuntu-latest", preflight)
                self.assertNotIn("secrets.", preflight)
                self.assertIn("name: Verify live production schema before signing", preflight)
                self.assertIn("python3 scripts/check-production-schema.py --wait-seconds 0", preflight)
                self.assertEqual(preflight.count('gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main"'), 2)
                self.assertIn("needs: [check, schema-preflight]", build)
                self.assertIn("needs.schema-preflight.result == 'success'", build)
                self.assertIn("needs: build", publish)
                self.assertIn("Verify live production schema before release", publish)
                self.assertIn("Verify full exact-main CI before release", publish)
                self.assertIn("needs: [check, schema-preflight, build, publish]", listing)
                self.assertIn("needs.schema-preflight.result == 'skipped'", listing)
                self.assertEqual("needs.schema-preflight.result == 'failure'" in listing, platform == "android")
                self.assertIn("needs.schema-preflight.result == 'failure'", report)

    def test_isolation_only_accepts_verified_source_and_disabled_autodeploy(self):
        app={"spec":{"name":"schoolday-api","services":[{"name":"api","source_dir":"apps/api",
             "github":{"repo":gate.REPO,"branch":"main","deploy_on_push":False}}]}}
        self.assertTrue(iso.isolated(app,"api"))
        self.assertFalse(iso.isolated(None,"api"))
        for bad in (True,None,"false",0):
            broken=copy.deepcopy(app)
            broken["spec"]["services"][0]["github"]["deploy_on_push"]=bad
            self.assertFalse(iso.isolated(broken,"api"))
        broken=copy.deepcopy(app)
        broken["spec"]["services"][0]["github"]["branch"]="dev"
        self.assertFalse(iso.isolated(broken,"api"))
        broken=copy.deepcopy(app)
        broken["spec"]["workers"]=[{"github":{"repo":gate.REPO,"branch":"main","deploy_on_push":True}}]
        self.assertFalse(iso.isolated(broken,"api"))

if __name__=="__main__":
    unittest.main()
