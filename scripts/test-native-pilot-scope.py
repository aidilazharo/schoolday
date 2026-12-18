#!/usr/bin/env python3
"""Source-level release scope guard; supplements, not replaces, native UI tests."""
from pathlib import Path
import re
import unittest
import xml.etree.ElementTree as ET

ROOT=Path(__file__).resolve().parents[1]
ANDROID_ROOT=ROOT/'apps/android/app/src/main'
ANDROID=ANDROID_ROOT/'java/com/schoolday/app'
IOS=ROOT/'apps/ios/Schoolday'
ANDROID_ATTRIBUTE='{http://schemas.android.com/apk/res/android}'

# These files contain the retained local demo's definitions and deliberate demo
# calls. A new native source file is included in the guard unless reviewed here.
ANDROID_DEMO={'GroupSettings.kt','WallView.kt','WallDatabase.kt','StudyToPlay.kt'}
IOS_DEMO={'ChatsView.swift','GroupSettings.swift','WallView.swift','WallDatabase.swift','StudyToPlayView.swift'}
LEGACY_ANDROID_BOUNDARY=re.compile(r'@Composable\s+private\s+fun\s+Schoolday\(')
DEFERRED=re.compile(
    r'\b(?:GroupSettings|ChatsView|WallView|StudyToPlayView|voteGroupBan|supportAccept|suspendPackages)\b'
    r'|\bVote to ban\b|\b(?:Schoolday|Workspace)\s*\('
)

def deferred_controls(source):
    # This intentionally does not ban ordinary room polls or administrator
    # resignation/removal votes, which are separate authorized features.
    return [match.group(0) for match in DEFERRED.finditer(source)]

def native_sources():
    for path in sorted(ANDROID.rglob('*.kt')):
        if path.name in ANDROID_DEMO:
            continue
        content=path.read_text()
        if path.name=='MainActivity.kt':
            # The live Activity and the retained private demo share this file.
            # Check the launch/activity portion without flagging demo-to-demo calls.
            content=LEGACY_ANDROID_BOUNDARY.split(content,maxsplit=1)[0]
        yield path,content
    for path in sorted(IOS.rglob('*.swift')):
        if path.name not in IOS_DEMO:
            yield path,path.read_text()

class NativePilotScope(unittest.TestCase):
    def test_release_entrypoints_use_authenticated_live_workspace(self):
        android=(ANDROID/'MainActivity.kt').read_text()
        ios=(IOS/'SchooldayApp.swift').read_text()
        self.assertRegex(android,r'setContent\s*\{[^\n]*\bLiveSchoolday\(\)')
        self.assertRegex(ios,r'WindowGroup\s*\{\s*LiveSchooldayView\(\)')
        self.assertRegex(android,LEGACY_ANDROID_BOUNDARY)

    def test_android_exposes_only_live_activity_to_launch(self):
        manifest=ET.parse(ANDROID_ROOT/'AndroidManifest.xml').getroot()
        activities=manifest.findall('./application/activity')+manifest.findall('./application/activity-alias')
        exported=[]
        launchers=[]
        for activity in activities:
            name=activity.get(ANDROID_ATTRIBUTE+'name','')
            if activity.get(ANDROID_ATTRIBUTE+'exported')=='true':
                exported.append(name)
            for intent in activity.findall('./intent-filter'):
                actions={item.get(ANDROID_ATTRIBUTE+'name') for item in intent.findall('action')}
                categories={item.get(ANDROID_ATTRIBUTE+'name') for item in intent.findall('category')}
                if 'android.intent.action.MAIN' in actions and 'android.intent.category.LAUNCHER' in categories:
                    launchers.append(name)
        self.assertEqual(exported,['.MainActivity'])
        self.assertEqual(launchers,['.MainActivity'])

    def test_device_enforcement_remains_disabled(self):
        self.assertRegex((ANDROID/'StudyDeviceControlReadiness.kt').read_text(),r'const val enforcementEnabled\s*=\s*false\b')
        self.assertRegex((IOS/'StudyDeviceControlReadiness.swift').read_text(),r'static let enforcementEnabled\s*=\s*false\b')

    def test_legacy_peer_penalties_and_escrow_not_wired_into_native_sources(self):
        for path,content in native_sources():
            with self.subTest(source=path.relative_to(ROOT)):
                self.assertEqual(deferred_controls(content),[])

    def test_scope_guard_detects_wiring_without_prohibiting_authorized_polls(self):
        for source in ('return ChatsView()', 'val route = ::GroupSettings',
                       'RoomMenu { Wallet().supportAccept(id) }', 'StudyToPlayView.init',
                       'Button("Vote to ban") {}', 'manager.suspendPackages(ids)'):
            with self.subTest(source=source):
                self.assertTrue(deferred_controls(source))
        self.assertEqual(deferred_controls('Button("Vote in poll") {}; removeAdministratorVote()'),[])

if __name__=='__main__':
    unittest.main()
