#!/usr/bin/env python3
"""Synthetic filesystem coverage for the opt-in native pilot source audit."""
from pathlib import Path
import tempfile
import unittest

from native_pilot_source_audit import audit_sources


ANDROID = Path('apps/android/app/src')
IOS = Path('apps/ios')
ANDROID_CANONICAL = ANDROID / 'main/java/com/schoolday/app'
IOS_TARGETS = ('Schoolday', 'LiveActivityShared', 'SchooldayLiveActivityWidget',
               'SchooldayNotificationService')
MARKER = 'WallView'


def finding(path):
    return f'{path.as_posix()}: deferred native pilot source marker: {MARKER}'


class NativePilotSourceAuditFixture(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        for path in (ANDROID / 'main/java', *(IOS / target for target in IOS_TARGETS)):
            (self.root / path).mkdir(parents=True)

    def source(self, path, content=MARKER):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding='utf-8')

    def test_clean_fixture_and_intentionally_excluded_variants(self):
        self.source(ANDROID_CANONICAL / 'LiveRoom.kt', 'fun room() = Unit')
        for target in IOS_TARGETS:
            self.source(IOS / target / 'LiveRoom.swift', 'struct LiveRoom {}')
        for variant in ('debug', 'test', 'androidTest'):
            self.source(ANDROID / variant / 'java/fixture/Preview.kt')
        for target in ('SchooldayTests', 'SchooldayStoreUITests'):
            self.source(IOS / target / 'Preview.swift')
        self.assertEqual(audit_sources(self.root), [])

    def test_android_source_sets_and_alternate_packages(self):
        paths = [
            ANDROID_CANONICAL / 'ExistingScreen.kt',
            ANDROID / 'main/java/fixture/Alternate.java',
            ANDROID / 'main/kotlin/fixture/KotlinSource.kt',
            ANDROID / 'release/java/fixture/Release.java',
            ANDROID / 'release/kotlin/fixture/Release.kt',
        ]
        for path in paths:
            self.source(path)
        self.assertCountEqual(audit_sources(self.root), map(finding, paths))

    def test_all_ios_target_source_directories(self):
        paths = [IOS / target / 'Nested/TargetScope.swift' for target in IOS_TARGETS]
        for path in paths:
            self.source(path)
        self.assertCountEqual(audit_sources(self.root), map(finding, paths))

    def test_exemptions_use_only_exact_canonical_paths(self):
        for name in ('GroupSettings.kt', 'WallView.kt', 'WallDatabase.kt', 'StudyToPlay.kt'):
            self.source(ANDROID_CANONICAL / name)
        for name in ('ChatsView.swift', 'GroupSettings.swift', 'WallView.swift',
                     'WallDatabase.swift', 'StudyToPlayView.swift'):
            self.source(IOS / 'Schoolday' / name)
        paths = [
            ANDROID / 'main/java/fixture/WallView.kt',
            ANDROID / 'release/java/com/schoolday/app/WallView.kt',
            IOS / 'Schoolday/Nested/WallView.swift',
            IOS / 'SchooldayLiveActivityWidget/WallView.swift',
        ]
        for path in paths:
            self.source(path)
        self.assertCountEqual(audit_sources(self.root), map(finding, paths))

    def test_only_canonical_activity_has_legacy_boundary(self):
        after_boundary = '@Composable\nprivate fun Schoolday() { WallView() }'
        canonical = ANDROID_CANONICAL / 'MainActivity.kt'
        self.source(canonical, 'fun live() = Unit\n' + after_boundary)
        self.assertEqual(audit_sources(self.root), [])
        self.source(canonical, 'fun live() = WallView()\n' + after_boundary)
        self.assertEqual(audit_sources(self.root), [finding(canonical)])

        other = ANDROID / 'main/java/fixture/MainActivity.kt'
        self.source(canonical, 'fun live() = Unit\n' + after_boundary)
        self.source(other, after_boundary)
        self.assertIn(finding(other), audit_sources(self.root))

    def test_missing_mandatory_root_reports_checkout_relative_path(self):
        missing = IOS / 'SchooldayNotificationService'
        (self.root / missing).rmdir()
        self.assertEqual(audit_sources(self.root), [
            f'Missing required native source directory: {missing.as_posix()}',
        ])


if __name__ == '__main__':
    unittest.main()
