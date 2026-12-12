#!/usr/bin/env python3
"""Source-level release scope guard; supplements, not replaces, native UI tests."""
from pathlib import Path
import re
import unittest

ROOT=Path(__file__).resolve().parents[1]
ANDROID=ROOT/'apps/android/app/src/main/java/com/schoolday/app'
IOS=ROOT/'apps/ios/Schoolday'

class NativePilotScope(unittest.TestCase):
    def test_release_entrypoints_use_authenticated_live_workspace(self):
        android=(ANDROID/'MainActivity.kt').read_text()
        ios=(IOS/'SchooldayApp.swift').read_text()
        self.assertRegex(android,r'setContent\s*\{[^\n]*\bLiveSchoolday\(\)')
        self.assertRegex(ios,r'WindowGroup\s*\{\s*LiveSchooldayView\(\)')
        self.assertRegex(android,r'@Composable\s+private\s+fun\s+Schoolday\(')

    def test_device_enforcement_remains_disabled(self):
        self.assertRegex((ANDROID/'StudyDeviceControlReadiness.kt').read_text(),r'const val enforcementEnabled\s*=\s*false\b')
        self.assertRegex((IOS/'StudyDeviceControlReadiness.swift').read_text(),r'static let enforcementEnabled\s*=\s*false\b')

    def test_legacy_peer_penalties_and_escrow_not_wired_into_live_roots(self):
        sources=[ANDROID/'LiveSchoolday.kt',ANDROID/'InstitutionRooms.kt',
                 ANDROID/'LiveMe.kt',ANDROID/'LiveAwards.kt',ANDROID/'LiveLearning.kt',
                 IOS/'LiveSchooldayView.swift']
        # Existing administrator resignation/removal votes are separate from
        # experimental peer punishment and are intentionally not blocked here.
        forbidden=r'\b(?:GroupSettings|WallView|StudyToPlayView|voteGroupBan|supportAccept|suspendPackages)\s*\(|\bVote to ban\b'
        for source in sources:
            with self.subTest(source=source.name):
                self.assertNotRegex(source.read_text(),forbidden)

if __name__=='__main__':
    unittest.main()
