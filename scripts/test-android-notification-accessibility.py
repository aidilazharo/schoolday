#!/usr/bin/env python3
"""Source contract for the Android notifications workspace; not a TalkBack test."""
from pathlib import Path
import re
import unittest

ANDROID = (Path(__file__).resolve().parents[1] /
           "apps/android/app/src/main/java/com/schoolday/app")
SCREEN = (ANDROID / "LiveNotifications.kt").read_text().split(
    "fun LiveNotifications(", 1
)[1].split("fun PushPermissionOnboarding(", 1)[0]
WORKSPACE = (ANDROID / "LiveSchoolday.kt").read_text()


class NotificationAccessibility(unittest.TestCase):
    def test_sign_in_never_launches_a_permission_prompt(self):
        source = (ANDROID / "LiveNotifications.kt").read_text()
        onboarding = source.split("fun PushPermissionOnboarding(", 1)[1]
        self.assertIn("refreshSchooldayPush(c,token)", onboarding)
        self.assertNotIn("RequestPermission", onboarding)
        self.assertNotIn("permissionAsked", onboarding)
        self.assertEqual(source.count("launch(Manifest.permission.POST_NOTIFICATIONS)"), 1)
        self.assertIn("permission.launch(Manifest.permission.POST_NOTIFICATIONS)", SCREEN)
        self.assertIn("ON_RESUME)deviceAllows=notificationsAllowed(c)", SCREEN)

    def test_registration_rechecks_access_after_token_fetch(self):
        source = (ANDROID / "LiveNotifications.kt").read_text()
        self.assertRegex(source, r'val value=fcmToken\(\)\s+if\(!mayRefresh\(\)\)return@withLock')
        self.assertRegex(source, r'val value=fcmToken\(\)\s+if\(!currentSession\(\)\)return@withLock\s+if\(!notificationsAllowed\(c\)\)')
        self.assertIn('NotificationPermissionPolicy.mayRefresh(isCurrent(),notificationsAllowed(c),disabled())', source)
        self.assertIn('private val pushRegistrationMutex=Mutex()', source)

    def test_back_label_matches_workspace_destination(self):
        self.assertRegex(WORKSPACE, r'LiveNotifications\([^\n]+\)\{page="Profile"\}')
        self.assertRegex(SCREEN, r'TextButton\(onClick=onBack\)\{Text\("Back to Profile"\)\}')

    def test_heading_navigation_and_polite_feedback(self):
        for title in ("Notifications", "Device permissions"):
            with self.subTest(title=title):
                self.assertRegex(
                    SCREEN, rf'Text\("{re.escape(title)}",\s*modifier=Modifier\.semantics\{{heading\(\)\}}'
                )
        self.assertRegex(
            SCREEN,
            r'Text\(notice,\s*modifier=Modifier\.semantics\{liveRegion=LiveRegionMode\.Polite\}',
        )

    def test_decorative_avatar_does_not_narrate_and_copy_can_wrap(self):
        self.assertRegex(
            SCREEN,
            r'Box\(Modifier\.clearAndSetSemantics\{\}\)\s*\{\s+GroupAvatar\([^\n]+\)'
            r'\s+\}\s+Column\(Modifier\.weight\(1f\)\)\s*\{\s+Text\(label,',
        )
        self.assertNotRegex(SCREEN, r'Text\(label,[^\n]*maxLines\s*=')


if __name__ == "__main__":
    unittest.main()
