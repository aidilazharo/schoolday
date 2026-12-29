#!/usr/bin/env python3
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

SCRIPT = Path(__file__).with_name("task-release-report.py").resolve()


class TaskReleaseReportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.git("init", "-q", "-b", "main")
        self.git("config", "user.email", "fixture@example.invalid")
        self.git("config", "user.name", "Fixture")
        self.git("commit", "--allow-empty", "-qm", "base")
        self.base = self.git("rev-parse", "HEAD")
        self.git("commit", "--allow-empty", "-qm", "implementation")
        self.implementation = self.git("rev-parse", "HEAD")
        self.git("tag", "schoolday-published/web/v1.2.3/" + self.implementation)
        self.git("tag", "schoolday-published/android/v1.2.2/" + self.base, self.base)
        # Valid-looking name with mismatched target, and annotated marker.
        self.git("tag", "schoolday-published/ios/v1.2.3/" + self.base, self.implementation)
        self.git("tag", "-a", "schoolday-published/ios/v1.2.4/" + self.implementation,
                 "-m", "not a workflow marker")
        self.git("checkout", "--detach", self.base)
        self.git("commit", "--allow-empty", "-qm", "detached candidate")
        self.detached = self.git("rev-parse", "HEAD")
        self.git("tag", "schoolday-published/ios/v1.2.5/" + self.detached)
        self.git("checkout", "main")
        (self.root / ".memory").mkdir()
        tasks = [
            {"id":"SD-001","implementationStatus":"completed","execution":{"latestTaskCommit":self.implementation}},
            {"id":"SD-002","implementationStatus":"code_pending","execution":{"latestTaskCommit":self.implementation}},
            {"id":"SD-003","implementationStatus":"completed","execution":{"sourceCommit":self.base},
             "evidence":["Previous verified source " + self.implementation, "Draft " + self.detached]},
            {"id":"SD-004","implementationStatus":"code_pending","execution":{"latestTaskCommit":self.detached}},
            {"id":"SD-005","implementationStatus":"completed","execution":{"latestTaskCommit":"f"*40}},
        ]
        (self.root / ".memory/implementation-backlog.json").write_text(json.dumps({"tasks":tasks}))
        self.git("add", ".memory")
        self.git("commit", "-qm", "tracker")
        self.source = self.git("rev-parse", "HEAD")

    def git(self, *args):
        return subprocess.run(["git", *args], cwd=self.root, check=True,
                              text=True, capture_output=True).stdout.strip()

    def invoke(self, source):
        return subprocess.run(["python3", str(SCRIPT), "--source", source], cwd=self.root,
                              capture_output=True, text=True)

    def test_exact_ancestry_and_independent_development_status(self):
        result = self.invoke(self.source)
        self.assertEqual(result.returncode, 0, result.stderr)
        data = json.loads(result.stdout)
        self.assertTrue(data["readOnly"])
        self.assertEqual(data["source"], self.source)
        self.assertEqual(data["ignoredMarkers"], 3)
        self.assertEqual(data["validMarkers"], 2)
        one, two, three, four, five = data["tasks"]
        self.assertEqual(one["developmentStatus"], "completed")
        self.assertEqual(two["developmentStatus"], "code_pending")
        self.assertEqual(one["includedInPublicationMarkers"], two["includedInPublicationMarkers"])
        self.assertEqual([m["platform"] for m in one["includedInPublicationMarkers"]], ["web"])
        self.assertEqual(three["sourceEvidence"], "missing_commit")
        self.assertEqual(three["historicalEvidenceCandidates"], [self.implementation])
        self.assertIsNone(three["taskCommit"])
        self.assertEqual(four["sourceEvidence"], "not_in_source_history")
        self.assertEqual(five["sourceEvidence"], "unavailable_or_invalid_commit")
        for row in (three, four, five):
            self.assertEqual(row["includedInPublicationMarkers"], [])
        self.assertEqual(self.git("status", "--porcelain"), "")

    def test_shallow_checkout_is_not_release_evidence(self):
        shallow = self.root / "shallow"
        self.git("clone", "--depth", "1", self.root.as_uri(), str(shallow))
        result = subprocess.run(["python3", str(SCRIPT), "--source", self.source], cwd=shallow,
                                capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)

    def test_no_implicit_head_or_missing_source(self):
        for invalid in ("HEAD", "a"*40, self.detached):
            self.assertNotEqual(self.invoke(invalid).returncode, 0)


if __name__ == "__main__":
    unittest.main()
