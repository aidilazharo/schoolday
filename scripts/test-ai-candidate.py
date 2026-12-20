#!/usr/bin/env python3
"""Offline exact-candidate pack tests. No provider requests, pushes or real branches."""
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

VERIFY = Path(__file__).with_name('verify-ai-candidate.py').resolve()


def git(root, *args, data=None):
    return subprocess.run(['git', '-C', str(root), *args], input=data,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True).stdout


class CandidatePackTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.source = Path(self.tmp.name)/'source'
        self.source.mkdir()
        git(self.source, 'init', '-b', 'main')
        git(self.source, 'config', 'user.name', 'Fixture')
        git(self.source, 'config', 'user.email', 'fixture@example.invalid')
        self.path = self.source/'apps/app/src/Example.ts'
        self.path.parent.mkdir(parents=True)
        self.path.write_text('export const count = 1;\n')
        self.shared=self.source/'apps/ios/LiveActivityShared/SchooldayActivityAttributes.swift'
        self.widget=self.source/'apps/ios/SchooldayLiveActivityWidget/SchooldayLiveActivityWidget.swift'
        for file in (self.shared,self.widget):
            file.parent.mkdir(parents=True,exist_ok=True)
            file.write_text('let value = 1\n')
        tracker=self.source/'.memory/implementation-backlog.json'
        tracker.parent.mkdir()
        tracker.write_text(json.dumps({'tasks':[{'id':'SD-101','title':'Native voice/video call and PdPR Live Activities','platform':'iOS'}]}))
        git(self.source, 'add', '.')
        git(self.source, 'commit', '-m', 'Base')
        self.base = git(self.source, 'rev-parse', 'HEAD').decode().strip()

    def candidate(self, path=None, message='Candidate'):
        target = path or self.path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text('export const count = 2;\n')
        git(self.source, 'add', '.')
        git(self.source, 'commit', '-m', message)
        candidate = git(self.source, 'rev-parse', 'HEAD').decode().strip()
        pack = git(self.source, 'pack-objects', '--stdout', '--revs', '--thin',
                   data=(candidate+'\n^'+self.base+'\n').encode())
        return candidate, base64.b64encode(pack).decode()

    def verify(self, candidate, payload, *, platform='web', event_sha=None):
        work = Path(self.tmp.name)/'verify'
        work.mkdir()
        # Fetch only the base object graph from the fixture, not the candidate.
        git(work, 'init')
        git(work, 'fetch', '--no-tags', str(self.source), self.base)
        git(work, 'checkout', '--detach', self.base)
        self.assertNotEqual(subprocess.run(['git','-C',str(work),'cat-file','-e',candidate],capture_output=True).returncode,0)
        env=dict(os.environ,CANDIDATE_BASE=self.base,CANDIDATE_SHA=candidate,
                 CANDIDATE_PLATFORM=platform,CANDIDATE_PACK=payload,
                 GITHUB_SHA=event_sha or self.base,GITHUB_REF='refs/heads/main')
        result=subprocess.run([sys.executable,str(VERIFY)],cwd=work,env=env,capture_output=True)
        return work,result

    def test_exact_pack_detached_checkout_no_remote_ref(self):
        candidate,pack=self.candidate()
        work,result=self.verify(candidate,pack)
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertEqual(git(work,'rev-parse','HEAD').decode().strip(),candidate)
        self.assertEqual(git(work,'for-each-ref','refs/heads').strip(),b'')
        self.assertEqual(git(work,'remote').strip(),b'')
        self.assertIn(b'count = 2',(work/'apps/app/src/Example.ts').read_bytes())

    def test_wrong_dispatch_base_is_rejected(self):
        candidate,pack=self.candidate()
        work,result=self.verify(candidate,pack,event_sha='f'*40)
        self.assertNotEqual(result.returncode,0)
        self.assertEqual(git(work,'rev-parse','HEAD').decode().strip(),self.base)

    def test_wrong_platform_is_rejected(self):
        candidate,pack=self.candidate()
        work,result=self.verify(candidate,pack,platform='ios')
        self.assertNotEqual(result.returncode,0)
        self.assertEqual(git(work,'rev-parse','HEAD').decode().strip(),self.base)

    def test_bogus_pack_is_rejected(self):
        candidate,_=self.candidate()
        work,result=self.verify(candidate,'not-an-object-pack')
        self.assertNotEqual(result.returncode,0)
        self.assertEqual(git(work,'rev-parse','HEAD').decode().strip(),self.base)

    def test_workflow_change_is_rejected(self):
        candidate,pack=self.candidate(self.source/'.github/workflows/test.yml')
        work,result=self.verify(candidate,pack)
        self.assertNotEqual(result.returncode,0)
        self.assertEqual(git(work,'rev-parse','HEAD').decode().strip(),self.base)

    def test_sd101_shared_and_widget_scope_accepts_coordinated_existing_files(self):
        self.shared.write_text('let value = 2\n')
        self.widget.write_text('let value = 2\n')
        git(self.source,'add','.')
        git(self.source,'commit','-m','fix: bounded idle backlog SD-101')
        candidate=git(self.source,'rev-parse','HEAD').decode().strip()
        pack=git(self.source,'pack-objects','--stdout','--revs','--thin',
                 data=(candidate+'\n^'+self.base+'\n').encode())
        work,result=self.verify(candidate,base64.b64encode(pack).decode(),platform='ios')
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertEqual(git(work,'rev-parse','HEAD').decode().strip(),candidate)

    def test_sd101_shared_scope_rejects_other_task(self):
        candidate,pack=self.candidate(self.shared,'fix: bounded idle backlog SD-100')
        work,result=self.verify(candidate,pack,platform='ios')
        self.assertNotEqual(result.returncode,0)
        self.assertEqual(git(work,'rev-parse','HEAD').decode().strip(),self.base)

    def test_sd101_scope_rejects_other_widget_file(self):
        candidate,pack=self.candidate(self.widget.parent/'Other.swift','fix: bounded idle backlog SD-101')
        work,result=self.verify(candidate,pack,platform='ios')
        self.assertNotEqual(result.returncode,0)

    def test_sd101_scope_rejects_new_extra_file(self):
        git(self.source,'rm',str(self.shared.relative_to(self.source)))
        git(self.source,'commit','-m','Fixture removes existing file')
        self.base=git(self.source,'rev-parse','HEAD').decode().strip()
        candidate,pack=self.candidate(self.shared,'fix: bounded idle backlog SD-101')
        work,result=self.verify(candidate,pack,platform='ios')
        self.assertNotEqual(result.returncode,0)


if __name__=='__main__':
    unittest.main()
