#!/usr/bin/env python3
"""Offline exact-tree, independent CI slot and metadata-only release tests."""
import copy
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

HERE = Path(__file__).resolve().parent


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, HERE / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


B = load("batch_test", "reviewed-candidate-batch.py")
CHECK = load("batch_check_test", "reviewed-candidate-batch-check.py")
TASKS = ["SD-016", "SD-039", "SD-079"]


class BatchFixtures(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        previous = Path.cwd()
        os.chdir(self.root)
        self.addCleanup(os.chdir, previous)
        self.git("init", "-b", "main")
        self.git("config", "user.name", "Fixture")
        self.git("config", "user.email", "fixture@example.invalid")
        self.write(".memory/implementation-backlog.json", json.dumps({"tasks": [
            {"id": task, "status": "partial", "implementationStatus": "code_pending"} for task in TASKS + ["SD-057"]]}))
        for n in range(4):
            self.write(f"apps/app/src/file{n}.ts", "export const value = 0;\n")
        self.base = self.commit("fixture base")
        self.drafts = []
        for n, task in enumerate(TASKS):
            # Drafts intentionally share one base, never a prior slot.
            self.git("reset", "--hard", self.base)
            self.write(f"apps/app/src/file{n}.ts", f"export const value = {n+1};\n")
            self.drafts.append((task, self.commit("fixture draft")))
        self.git("reset", "--hard", self.base)
        self.payload = B.prepare(self.base, self.drafts)

    def git(self, *args):
        return subprocess.run(["git", *args], check=True, capture_output=True).stdout

    def write(self, path, text):
        target = Path(path)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text)

    def commit(self, message):
        self.git("add", ".")
        self.git("commit", "-m", message)
        return self.git("rev-parse", "HEAD").decode().strip()

    def receipt(self, payload=None, mixed=False):
        self.write(B.RECEIPT, json.dumps(self.payload if payload is None else payload))
        if mixed:
            self.write("docs/mixed.md", "unexpected")
        return self.commit("batch receipt")

    def fetch(self, blob, remaining):
        raw = self.git("cat-file", "blob", blob)
        if len(raw) > remaining:
            raise ValueError("oversized")
        return raw

    def test_three_candidates_same_receipt_exact_independent_child(self):
        receipt = self.receipt()
        self.assertEqual(B.slot_tasks(receipt), TASKS)
        trees = set()
        for n, task in enumerate(TASKS):
            candidate, tree = B.reconstruct(receipt, task, self.fetch)
            self.assertEqual(B.V.parent(candidate), receipt)
            self.assertEqual(B.V.git("rev-parse", candidate+"^{tree}").decode().strip(), tree)
            self.assertEqual(B.V.changes(receipt, candidate), self.payload["slots"][n]["changes"])
            self.assertEqual(B.reconstruct(receipt, task, self.fetch), (candidate, tree))
            for other in range(3):
                expected = n+1 if n == other else 0
                self.assertEqual(self.git("show", candidate+f":apps/app/src/file{other}.ts").decode(),
                                 f"export const value = {expected};\n")
            trees.add(tree)
        self.assertEqual(len(trees), 3)
        self.assertEqual(self.git("rev-parse", "HEAD").decode().strip(), receipt)

    def test_duplicate_or_four_slots_rejected(self):
        for slots in ([self.payload["slots"][0]]*2, self.payload["slots"]*2, []):
            with self.assertRaises(ValueError):
                B.valid_inventory(self.base, dict(self.payload, slots=slots))

    def test_distinct_four_slots_rejected(self):
        self.write("apps/app/src/file3.ts", "export const value = 4;\n")
        four = self.commit("fourth")
        fourth = B.V.prepare("SD-057", self.base, four)
        with self.assertRaises(ValueError):
            B.valid_inventory(self.base, dict(self.payload, slots=self.payload["slots"]+[fourth]))

    def test_wrong_parent_or_wrong_before_blob(self):
        for change in ("parent", "before"):
            invalid = copy.deepcopy(self.payload)
            if change == "parent":
                invalid["slots"][1]["reviewedBase"] = "f"*40
            else:
                invalid["slots"][1]["changes"]["apps/app/src/file1.ts"]["before"]["blob"] = "f"*40
            with self.assertRaises(ValueError):
                B.valid_inventory(self.base, invalid)

    def test_mixed_receipt_rejected(self):
        receipt = self.receipt(mixed=True)
        with self.assertRaises(ValueError):
            B.read_receipt(receipt)

    def test_duplicate_json_property_rejected(self):
        self.write(B.RECEIPT, '{"schema":1,"schema":1}')
        receipt = self.commit("duplicate key")
        with self.assertRaises(ValueError):
            B.read_receipt(receipt)

    def test_missing_task_or_tampered_source_rejected(self):
        receipt = self.receipt()
        with self.assertRaises(ValueError):
            B.reconstruct(receipt, "SD-057", self.fetch)
        with self.assertRaises(ValueError):
            B.reconstruct(receipt, TASKS[0], lambda blob, remaining: self.fetch(blob, remaining)+b"altered")

    def test_candidate_cannot_change_legacy_or_batch_harness(self):
        for path in ("scripts/verify-reviewed-candidate.py", "scripts/reviewed-candidate-batch.py",
                     "scripts/reviewed-candidate-batch-check.py", "scripts/test-reviewed-candidate-batch.py",
                     ".github/workflows/reviewed-candidate-batch.yml", B.RECEIPT):
            self.git("reset", "--hard", self.base)
            self.write(path, "not reviewed")
            draft = self.commit("bad draft")
            with self.assertRaises(ValueError):
                B.prepare(self.base, [(TASKS[0], draft)])

    def test_receipt_is_not_a_platform_source_release(self):
        self.receipt()
        for platform in ("web","android","ios"):
            env = dict(os.environ)
            env.pop("GITHUB_OUTPUT", None)
            result = subprocess.run(["bash", str(HERE / "release-change.sh"), platform, self.base],
                                    env=env, check=True, capture_output=True, text=True)
            self.assertIn("changed=false", result.stdout)

    def test_plan_event_exact_main_and_parent(self):
        receipt = self.receipt()
        event = self.root.parent / (self.root.name+"event.json")
        self.addCleanup(event.unlink, missing_ok=True)
        event.write_text(json.dumps({"before": self.base, "after": receipt}))
        env = {"GITHUB_SHA": receipt, "GITHUB_REF":"refs/heads/main",
               "GITHUB_EVENT_NAME":"push", "GITHUB_EVENT_PATH":str(event)}
        with mock.patch.dict(os.environ, env):
            self.assertEqual(B.event_receipt(), receipt)
            event.write_text(json.dumps({"before":"f"*40,"after":receipt}))
            with self.assertRaises(ValueError):
                B.event_receipt()


class EvidenceFixtures(unittest.TestCase):
    def setUp(self):
        self.base, self.candidate, self.tree = "a"*40, "b"*40, "c"*40
        self.task, self.run_id = "SD-039", 42
        self.run = {"id":42,"path":CHECK.WORKFLOW,"head_sha":self.base,"head_branch":"main",
                    "event":"push","display_title":f"Reviewed batch {self.base}",
                    "head_repository":{"full_name":CHECK.C.REPO},"run_attempt":1,
                    "status":"completed","conclusion":"success"}
        def job(name, steps):
            return {"name":name,"status":"completed","conclusion":"success",
                    "steps":[{"name":s,"status":"completed","conclusion":"success"} for s in steps]}
        self.jobs = [job(CHECK.PLAN,CHECK.PLAN_STEPS)]
        for task in TASKS:
            for kind, steps in CHECK.C.REQUIRED.items():
                self.jobs.append(job(f"{kind} ({task})", steps | {CHECK.C.VERIFIER} |
                                     CHECK.C.EXTRA.get(task,{}).get(kind,set())))
        for n, job in enumerate(self.jobs,1):
            job["id"]=n
        self.main_reads = self.run_reads = 0
        self.advance = self.retry = False
        self.proof = B.marker(self.task,self.base,self.candidate,self.tree)

    def query(self,path):
        if path=="git/ref/heads/main":
            self.main_reads+=1
            return {"object":{"sha":"f"*40 if self.advance and self.main_reads>1 else self.base}}
        if path==f"actions/runs/{self.run_id}":
            self.run_reads+=1
            r=copy.deepcopy(self.run)
            if self.retry and self.run_reads>1:r["run_attempt"]+=1
            return r
        if path==f"actions/runs/{self.run_id}/attempts/1/jobs?per_page=100":
            return {"total_count":len(self.jobs),"jobs":copy.deepcopy(self.jobs)}
        raise AssertionError(path)

    def inspect(self):
        return CHECK.inspect(self.task,self.base,self.candidate,self.run_id,self.query,
                             lambda *args:(TASKS,self.tree),
                             lambda n:"2026-12-30T00:00:00.000Z "+self.proof+"\n")

    def test_all_required_jobs_pass(self):
        self.assertEqual(self.inspect(),"passed")

    def test_failed_unrelated_slot_does_not_block_good_slot(self):
        self.run["conclusion"]="failure"
        self.jobs[-1]["conclusion"]="failure"
        self.assertEqual(self.inspect(),"passed")

    def test_failed_selected_slot_or_skipped_required_step(self):
        self.run["conclusion"]="failure"
        job=next(j for j in self.jobs if j["name"]=="native-ios (SD-039)")
        job["conclusion"]="failure"
        self.assertEqual(self.inspect(),"failed")
        job["conclusion"]="success"
        next(s for s in job["steps"] if s["name"]=="Verify iOS cutover resource and offline runtime")["conclusion"]="skipped"
        self.assertEqual(self.inspect(),"failed")

    def test_plan_failure_denied(self):
        self.jobs[0]["conclusion"]="failure"
        self.assertEqual(self.inspect(),"failed")

    def test_wrong_marker_denied(self):
        self.proof=self.proof.replace(self.tree,"f"*40)
        self.assertEqual(self.inspect(),"failed")

    def test_duplicate_marker_denied(self):
        self.proof=self.proof+"\n"+self.proof
        self.assertEqual(self.inspect(),"failed")

    def test_cancelled_or_missing_job_denied(self):
        self.run["conclusion"]="cancelled"
        self.assertEqual(self.inspect(),"failed")
        self.run["conclusion"]="success"
        self.jobs.pop()
        self.assertEqual(self.inspect(),"failed")

    def test_duplicate_job_id_denied(self):
        self.jobs[-1]["id"]=self.jobs[-2]["id"]
        self.assertEqual(self.inspect(),"failed")

    def test_wrong_workflow_ref_denied(self):
        self.run["path"]="other.yml"
        self.assertEqual(self.inspect(),"invalid")

    def test_main_move_or_attempt_change_denied(self):
        self.advance=True
        self.assertEqual(self.inspect(),"superseded")
        self.advance=False
        self.run_reads=self.main_reads=0
        self.retry=True
        self.assertEqual(self.inspect(),"superseded")

    def test_exact_matrix_preserves_legacy_job_steps(self):
        legacy=(HERE.parent/".github/workflows/reviewed-candidate-checks.yml").read_text()
        batch=(HERE.parent/".github/workflows/reviewed-candidate-batch.yml").read_text()
        self.assertNotIn("secrets.",batch)
        self.assertNotIn("vars.",batch)
        self.assertNotIn("https://api.schoolday.my",batch)
        self.assertNotIn("actions/upload-artifact@",batch)
        self.assertEqual(batch.count("persist-credentials: false"),8)
        body=batch.split("  api-content:\n",1)[1]
        body="  api-content:\n"+body
        old=legacy.split("jobs:\n",1)[1]
        # Invert only permitted transport and fan-out differences. Any omitted,
        # changed, or weakened existing CI step makes this comparison fail.
        pattern=r"(?m)^  ([a-z-]+):\n    needs: plan\n    name: \1 \(\$\{\{ matrix.task \}\}\)\n    strategy:\n      fail-fast: false\n      max-parallel: 3\n      matrix:\n        task: \$\{\{ fromJSON\(needs.plan.outputs.tasks\) \}\}\n"
        normalized,count=re.subn(pattern,r"  \1:\n",body)
        self.assertEqual(count,len(CHECK.C.REQUIRED))
        normalized=normalized.replace("if: github.event_name == 'push' && github.ref == 'refs/heads/main'",
                   "if: (github.event_name == 'workflow_dispatch' || github.event_name == 'push') && github.ref == 'refs/heads/main'")
        normalized=normalized.replace("        BATCH_TASK: ${{ matrix.task }}\n        REVIEW_BLOB_TOKEN: ${{ github.token }}\n",
                   """        REVIEW_TRANSPORT: ${{ github.event_name == 'push' && 'receipt' || 'dispatch' }}
        REVIEW_BLOB_TOKEN: ${{ github.event_name == 'push' && github.token || '' }}
        REVIEW_TASK: ${{ inputs.reviewTask }}
        CANDIDATE_BASE: ${{ inputs.baseSha }}
        CANDIDATE_SHA: ${{ inputs.candidateSha }}
        CANDIDATE_PACK: ${{ inputs.candidatePack }}
""")
        normalized=normalized.replace("run: python3 scripts/reviewed-candidate-batch.py verify",
                                      "run: python3 scripts/verify-reviewed-candidate.py")
        self.assertEqual(normalized,old)


if __name__ == "__main__":
    unittest.main()
