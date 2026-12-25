#!/usr/bin/env python3
"""Regression tests for the separate reviewed exact-candidate transport."""
import base64
import copy
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

VERIFY = Path(__file__).with_name("verify-reviewed-candidate.py").resolve()


def git(root, *args, data=None):
    return subprocess.run(["git", "-C", str(root), *args], input=data,
                          capture_output=True, check=True).stdout


class ReviewChecks(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.repo = Path(self.tmp.name) / "source"
        self.repo.mkdir()
        git(self.repo, "init", "-b", "main")
        git(self.repo, "config", "user.email", "fixture@example.invalid")
        git(self.repo, "config", "user.name", "Fixture")
        self.write("apps/app/src/Example.ts", "export const example = 1;\n")
        self.write("apps/ios/Schoolday/Example.swift", "let example = 1\n")
        self.write(".github/workflows/build-native.yml", "name: Native checks\n")
        self.write(".memory/implementation-backlog.json", json.dumps({"tasks":[{"id":"SD-039","status":"partial","implementationStatus":"code_pending"}]}))
        self.base = self.commit("Fixture base")
        self.review_path = ".memory/candidate-reviews/SD-039.json"

    def write(self, path, text):
        target = self.repo / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text)

    def commit(self, message):
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-m", message)
        return git(self.repo, "rev-parse", "HEAD").decode().strip()

    def patch(self):
        self.write("apps/app/src/Example.ts", "export const example = 2;\n")
        self.write("apps/ios/Schoolday/Example.swift", "let example = 2\n")
        self.write("apps/ios/SchooldayTests/ExampleTests.swift", "let expected = 2\n")
        self.write(".github/workflows/build-native.yml", "name: Native checks\n# reviewed change\n")

    def prepare(self, base, candidate):
        return subprocess.run([sys.executable, str(VERIFY), "prepare", "SD-039", base, candidate], cwd=self.repo, capture_output=True)

    def reviewed(self, receipt_mutator=None, mixed_base=False):
        self.patch()
        draft = self.commit("Reviewed draft")
        p = self.prepare(self.base, draft)
        self.assertEqual(p.returncode, 0, p.stderr)
        review = json.loads(p.stdout)
        if receipt_mutator:
            receipt_mutator(review)
        git(self.repo, "reset", "--hard", self.base)
        self.write(self.review_path, json.dumps(review))
        if mixed_base:
            self.write("docs/mixed.md", "Unexpected main change")
        reviewed_base = self.commit("Review receipt")
        self.patch()
        candidate = self.commit("Exact candidate")
        return reviewed_base, candidate

    def verify(self, base, candidate, task="SD-039", payload=None, event_sha=None, event_ref="refs/heads/main"):
        work = Path(self.tmp.name) / "verify"
        work.mkdir()
        git(work, "init")
        git(work, "fetch", "--no-tags", str(self.repo), base)
        git(work, "checkout", "--detach", base)
        if payload is None:
            pack = git(self.repo, "pack-objects", "--stdout", "--revs", "--thin", data=(candidate+"\n^"+base+"\n").encode())
            payload = base64.b64encode(pack).decode()
        env = dict(os.environ, REVIEW_TASK=task, CANDIDATE_BASE=base,
                   CANDIDATE_SHA=candidate, CANDIDATE_PACK=payload,
                   GITHUB_SHA=event_sha or base, GITHUB_REF=event_ref)
        result = subprocess.run([sys.executable, str(VERIFY)], cwd=work, env=env, capture_output=True)
        return result, work

    def rejected(self, base, candidate, **kw):
        result, work = self.verify(base, candidate, **kw)
        self.assertNotEqual(result.returncode, 0, result.stdout)
        self.assertEqual(git(work, "rev-parse", "HEAD").decode().strip(), base)

    def test_cross_platform_review_exact_checkout_without_remote_refs(self):
        base,candidate = self.reviewed()
        result,work = self.verify(base,candidate)
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertIn(candidate.encode(),result.stdout)
        self.assertEqual(git(work,"rev-parse","HEAD").decode().strip(), candidate)
        self.assertEqual(git(work,"for-each-ref","refs/heads").strip(),b"")
        self.assertEqual(git(work,"remote").strip(),b"")
        self.assertEqual((work/"apps/ios/Schoolday/Example.swift").read_text(),"let example = 2\n")

    def test_extra_file_rejected(self):
        base,_ = self.reviewed()
        git(self.repo,"reset","--soft",base)
        self.write("apps/api/src/extra.mjs","export const surprise=1;\n")
        self.rejected(base,self.commit("Extra file"))

    def test_altered_test_rejected(self):
        base,_ = self.reviewed()
        git(self.repo,"reset","--soft",base)
        self.write("apps/ios/SchooldayTests/ExampleTests.swift","let expected = 3\n")
        self.rejected(base,self.commit("Tampered test"))

    def test_missing_part_rejected(self):
        base,_ = self.reviewed()
        git(self.repo,"reset","--soft",base)
        git(self.repo,"restore","--source",base,"--staged","--worktree","apps/app/src/Example.ts")
        self.rejected(base,self.commit("Missing part"))

    def test_mismatched_receipt_base(self):
        base,candidate = self.reviewed(lambda r: r.update(reviewedBase="f"*40))
        self.rejected(base,candidate)

    def test_mixed_main_review_commit_rejected(self):
        base,candidate = self.reviewed(mixed_base=True)
        self.rejected(base,candidate)

    def test_stale_receipt_after_main_advance(self):
        base,_=self.reviewed()
        git(self.repo,"reset","--hard",base)
        self.write("docs/advance.md","Next main commit")
        advanced=self.commit("Main advanced")
        self.patch()
        self.rejected(advanced,self.commit("Rebased without new receipt"))

    def test_wrong_task_rejected(self):
        base,candidate=self.reviewed()
        self.rejected(base,candidate,task="SD-046")

    def test_wrong_event_revision_rejected(self):
        base,candidate=self.reviewed()
        self.rejected(base,candidate,event_sha="f"*40)

    def test_wrong_ref_rejected(self):
        base,candidate=self.reviewed()
        self.rejected(base,candidate,event_ref="refs/heads/other")

    def test_wrong_candidate_parent_rejected(self):
        base,candidate=self.reviewed()
        self.write("apps/app/src/Example.ts","export const example=3;\n")
        self.rejected(base,self.commit("Wrong parent"))

    def test_bad_pack_rejected(self):
        base,candidate=self.reviewed()
        self.rejected(base,candidate,payload="not a pack")

    def test_oversized_pack_rejected(self):
        base,candidate=self.reviewed()
        self.rejected(base,candidate,payload="A"*60004)

    def test_review_receipt_cannot_modify_itself(self):
        self.write(self.review_path,"{}")
        self.assertNotEqual(self.prepare(self.base,self.commit("Self approval")).returncode,0)

    def test_review_harness_cannot_be_modified(self):
        self.write("scripts/verify-reviewed-candidate.py","print('forged')\n")
        self.assertNotEqual(self.prepare(self.base,self.commit("Harness modification")).returncode,0)

    def test_new_workflow_rejected(self):
        self.write(".github/workflows/publish-new.yml","name: Unsafe\n")
        self.assertNotEqual(self.prepare(self.base,self.commit("New workflow")).returncode,0)

    def test_new_allowed_name_workflow_still_rejected(self):
        self.write(".github/workflows/publish-ios.yml","name: Unsafe\n")
        self.assertNotEqual(self.prepare(self.base,self.commit("New workflow")).returncode,0)

    def test_protected_credential_rejected(self):
        self.write("apps/api/private-key.pem","fixture only\n")
        self.assertNotEqual(self.prepare(self.base,self.commit("Sensitive path")).returncode,0)

    def test_symlink_rejected(self):
        target=self.repo/"apps/app/src/link.ts"
        target.symlink_to("Example.ts")
        self.assertNotEqual(self.prepare(self.base,self.commit("Symlink")).returncode,0)

    def test_deletion_rejected(self):
        git(self.repo,"rm","apps/app/src/Example.ts")
        self.assertNotEqual(self.prepare(self.base,self.commit("Deletion")).returncode,0)

    def test_mode_change_rejected(self):
        (self.repo/"apps/app/src/Example.ts").chmod(0o755)
        self.assertNotEqual(self.prepare(self.base,self.commit("Mode change")).returncode,0)

    def test_completed_task_not_reviewable(self):
        self.write(".memory/implementation-backlog.json",json.dumps({"tasks":[{"id":"SD-039","implementationStatus":"completed"}]}))
        base=self.commit("Task complete")
        self.patch()
        self.assertNotEqual(self.prepare(base,self.commit("More source")).returncode,0)



SPEC = importlib.util.spec_from_file_location("review_check", VERIFY.with_name("check-reviewed-candidate.py"))
CHECK = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(CHECK)


class ReceiptChecks(unittest.TestCase):
    def setUp(self):
        self.base, self.candidate = "a"*40, "b"*40
        self.task, self.run_id = "SD-039", 42
        self.run = {"id":self.run_id, "path":CHECK.WORKFLOW, "head_sha":self.base,
                    "head_branch":"main", "event":"workflow_dispatch",
                    "head_repository":{"full_name":CHECK.REPO}, "run_attempt":1,
                    "status":"completed", "conclusion":"success",
                    "display_title":f"Reviewed candidate {self.task} {self.candidate}"}
        self.jobs = []
        for name, steps in CHECK.REQUIRED.items():
            names = steps | {CHECK.VERIFIER} | CHECK.EXTRA[self.task].get(name,set())
            self.jobs.append({"name":name,"status":"completed","conclusion":"success",
                              "steps":[{"name":s,"status":"completed","conclusion":"success"} for s in names]})
        self.main_checks=0
        self.run_checks=0
        self.advance=False
        self.retry=False

    def query(self,path):
        if path=="git/ref/heads/main":
            self.main_checks+=1
            return {"object":{"sha":"c"*40 if self.advance and self.main_checks>1 else self.base}}
        if path==f"actions/runs/{self.run_id}":
            self.run_checks+=1
            value=copy.deepcopy(self.run)
            if self.retry and self.run_checks>1:
                value["run_attempt"]+=1
            return value
        if path==f"actions/runs/{self.run_id}/attempts/1/jobs?per_page=100":
            return {"total_count":len(self.jobs),"jobs":copy.deepcopy(self.jobs)}
        raise AssertionError(path)

    def inspect(self):
        return CHECK.inspect(self.task,self.base,self.candidate,self.run_id,self.query)

    def test_exact_review_receipt_all_jobs(self):
        self.assertEqual(self.inspect(),"passed")

    def test_wrong_workflow_never_substitutes_for_review(self):
        self.run["path"]=".github/workflows/build-native.yml"
        self.assertEqual(self.inspect(),"invalid")

    def test_wrong_candidate_title(self):
        self.run["display_title"]=f"Reviewed candidate {self.task} {'c'*40}"
        self.assertEqual(self.inspect(),"invalid")

    def test_pending_or_failed_run(self):
        self.run["status"]="in_progress"
        self.assertEqual(self.inspect(),"pending")
        self.run.update(status="completed",conclusion="failure")
        self.assertEqual(self.inspect(),"failed")

    def test_missing_job(self):
        self.jobs.pop()
        self.assertEqual(self.inspect(),"failed")

    def test_duplicate_job(self):
        self.jobs[-1]=copy.deepcopy(self.jobs[0])
        self.assertEqual(self.inspect(),"failed")

    def test_skipped_required_task_specific_step(self):
        step=next(s for j in self.jobs for s in j["steps"] if s["name"]=="Verify iOS cutover resource and offline runtime")
        step["conclusion"]="skipped"
        self.assertEqual(self.inspect(),"failed")

    def test_missing_exact_candidate_verifier(self):
        self.jobs[0]["steps"]=[s for s in self.jobs[0]["steps"] if s["name"]!=CHECK.VERIFIER]
        self.assertEqual(self.inspect(),"failed")

    def test_main_moves_during_verification(self):
        self.advance=True
        self.assertEqual(self.inspect(),"superseded")

    def test_retry_begins_during_verification(self):
        self.retry=True
        self.assertEqual(self.inspect(),"superseded")

    def test_workflow_has_all_review_jobs_and_required_steps(self):
        workflow=VERIFY.parent.parent/".github/workflows/reviewed-candidate-checks.yml"
        text=workflow.read_text()
        for name,steps in CHECK.REQUIRED.items():
            self.assertIn("\n  "+name+":\n",text)
            for step in steps:
                self.assertIn("- name: "+step+"\n",text)
        self.assertEqual(text.count("- name: "+CHECK.VERIFIER),len(CHECK.REQUIRED))
        self.assertEqual(text.count("persist-credentials: false"),len(CHECK.REQUIRED))
        for extra in CHECK.EXTRA.values():
            for steps in extra.values():
                for step in steps:self.assertIn("- name: "+step+"\n",text)
        self.assertNotIn("secrets.",text)
        self.assertNotIn("vars.",text)
        self.assertNotIn("https://api.schoolday.my",text)
        self.assertNotIn("actions/upload-artifact@",text)
        self.assertNotIn("reviewed-candidate-checks.yml",(VERIFY.parent/"check-main-ci.py").read_text())


if __name__=="__main__":
    unittest.main()
