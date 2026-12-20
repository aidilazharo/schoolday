#!/usr/bin/env python3
"""Verify a bounded exact candidate pack in the main-triggered, read-only CI job."""
import base64
import binascii
import json
import os
import re
import subprocess
import sys

SHA = re.compile(r'[a-f0-9]{40}')
MAX_PACK_B64 = 60000
MAX_CHANGED_BYTES = 256 * 1024
SD101_IOS_EXTRA = frozenset((
    "apps/ios/LiveActivityShared/SchooldayActivityAttributes.swift",
    "apps/ios/SchooldayLiveActivityWidget/SchooldayLiveActivityWidget.swift",
))


def git(*args, data=None):
    return subprocess.run(
        ['git', '--no-replace-objects', '-c', 'core.hooksPath=/dev/null',
         '-c', 'core.fsmonitor=false', *args],
        input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        check=True, timeout=90,
    ).stdout


def permitted(path, platform, task_id=None):
    parts = path.split('/')
    if any(p in ('', '.', '..') or p.startswith('.') for p in parts):
        return False
    if platform == 'web':
        if path in ('apps/app/index.html', 'apps/app/public/manifest.webmanifest', 'apps/app/public/manifest.json') or re.fullmatch(r'apps/app/public/[A-Za-z0-9_-]+\.svg', path):
            return True
        if re.search(r'(^|[._/-])(test|spec|secret|credential|config|lock|env)([._/-]|$)', path, re.I):
            return False
        return bool(re.fullmatch(r'apps/app/src/[A-Za-z0-9_./-]+\.(?:ts|tsx|js|mjs|css|html)', path))
    if platform == 'api':
        if any(p.lower() in ('test', 'tests', 'build', 'scripts', 'node_modules') for p in parts):
            return False
        if re.search(r'(^|[._/-])(test|spec|secrets?|credentials?|config|lock|env|signing)([._/-]|$)', path, re.I):
            return False
        return bool(re.fullmatch(r'(?:apps/api/src|apps/signalling/src|packages/[^/]+/src)/[A-Za-z0-9_./-]+\.(?:js|mjs|ts)', path) or path == 'apps/signalling/server.mjs')
    if platform not in ('android', 'ios'):
        return False
    if any(p.lower() in ('test', 'tests', 'androidtest', 'build', 'resources', 'assets', 'scripts') for p in parts):
        return False
    if re.search(r'(^|[._/-])(test|spec|secrets?|credentials?|config|lock|env|signing)([._/-]|$)', path, re.I):
        return False
    if platform == 'android':
        return bool(re.fullmatch(r'apps/android/app/src/main/java/com/schoolday/app/[A-Za-z0-9_./-]+\.kt', path))
    if task_id == 'SD-101' and path in SD101_IOS_EXTRA:
        return True
    return bool(re.fullmatch(r'apps/ios/Schoolday/[A-Za-z0-9_./-]+\.swift', path))


def entry(revision, path):
    row = git('ls-tree', '-z', revision, '--', path)
    if not row:
        return None
    header, name = row[:-1].split(b'\t', 1)
    mode, kind, object_id = header.decode().split()
    if name.decode() != path or kind != 'blob' or mode not in ('100644', '100755') or not SHA.fullmatch(object_id):
        raise ValueError('Invalid changed file identity')
    return mode, object_id


def verify(base, candidate, platform, encoded, event_sha, event_ref):
    if not SHA.fullmatch(base) or not SHA.fullmatch(candidate) or candidate == base or event_sha != base or event_ref != 'refs/heads/main':
        raise ValueError('Candidate must target the exact dispatched main commit')
    if platform not in ('web', 'android', 'ios', 'api') or not encoded or len(encoded) > MAX_PACK_B64:
        raise ValueError('Candidate pack exceeds the bounded contract')
    if git('rev-parse', 'HEAD').decode().strip() != base or git('status', '--porcelain'):
        raise ValueError('Main checkout differs from candidate base')
    pack = base64.b64decode(encoded, validate=True)
    if not pack.startswith(b'PACK') or int.from_bytes(pack[8:12], 'big') > 512:
        raise ValueError('Invalid or oversized object inventory')
    git('index-pack', '--stdin', '--fix-thin', '--strict', data=pack)
    if git('cat-file', '-t', candidate).strip() != b'commit' or git('rev-list', '--parents', '-n', '1', candidate).decode().split() != [candidate, base]:
        raise ValueError('Exact candidate commit/parent mismatch')
    rows = git('diff-tree', '--no-commit-id', '-r', '--no-renames', '--name-status', '-z', base, candidate).split(b'\0')
    if not rows or rows[-1] != b'' or (len(rows)-1) % 2 or not 1 <= (len(rows)-1)//2 <= 20:
        raise ValueError('Invalid candidate diff')
    # A trusted runner-generated candidate subject binds the exceptional scope
    # to SD-101, and the task must exist on the exact dispatched main base.
    task_id = None
    if platform == 'ios' and any(rows[i+1].decode() in SD101_IOS_EXTRA for i in range(0,len(rows)-1,2)):
        if git('show','-s','--format=%s',candidate).decode().strip() != 'fix: bounded idle backlog SD-101':
            raise ValueError('Live Activity source scope requires SD-101')
        raw = git('show',base+':.memory/implementation-backlog.json')
        if len(raw)>4_000_000:
            raise ValueError('Oversized task tracker')
        tracker=json.loads(raw)
        matches=[t for t in tracker.get('tasks',[]) if isinstance(t,dict) and t.get('id')=='SD-101']
        if len(matches)!=1 or matches[0].get('title')!='Native voice/video call and PdPR Live Activities' or matches[0].get('platform')!='iOS':
            raise ValueError('SD-101 not present on exact main')
        task_id='SD-101'
    size = 0
    for i in range(0, len(rows)-1, 2):
        action, path = rows[i], rows[i+1].decode()
        if action not in (b'A', b'M') or (path in SD101_IOS_EXTRA and action != b'M') or not permitted(path, platform, task_id):
            raise ValueError('Out-of-scope candidate change')
        before, after = entry(base, path), entry(candidate, path)
        if after is None or after[0] != (before[0] if before else '100644') or (action == b'M') != bool(before):
            raise ValueError('Invalid changed file mode')
        size += int(git('cat-file', '-s', after[1]))
        if size > MAX_CHANGED_BYTES:
            raise ValueError('Candidate source exceeds the bounded contract')
        source = git('cat-file', 'blob', after[1])
        if b'\0' in source:
            raise ValueError('Non-text candidate file')
        source.decode('utf-8')
    git('diff', '--check', base, candidate)
    # Detached CI checkout creates no branch and never writes to GitHub.
    git('checkout', '--detach', candidate)
    if git('rev-parse', 'HEAD').decode().strip() != candidate or git('status', '--porcelain'):
        raise ValueError('Candidate checkout could not be verified')
    print('Verified exact candidate '+candidate+' on '+base)


if __name__ == '__main__':
    try:
        verify(*(os.getenv(key, '') for key in ('CANDIDATE_BASE', 'CANDIDATE_SHA', 'CANDIDATE_PLATFORM', 'CANDIDATE_PACK', 'GITHUB_SHA', 'GITHUB_REF')))
    except (ValueError, OSError, subprocess.SubprocessError, binascii.Error, UnicodeError):
        print('Candidate verification failed; no application checks were run.', file=sys.stderr)
        sys.exit(1)
