#!/usr/bin/env python3
"""Verify app-assistant boundary and explicit destinations without a device or service."""
import unittest
from pathlib import Path
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
ANDROID = ROOT / "apps/android/app/src/main"
NS = "{http://schemas.android.com/apk/res/android}"

class AssistantBoundaryTests(unittest.TestCase):
    def test_manifest_uses_existing_launcher_only(self):
        root = ET.parse(ANDROID / "AndroidManifest.xml").getroot()
        activities = root.findall("./application/activity")
        by_name = {item.get(NS+"name"): item for item in activities}
        self.assertEqual(len(by_name), len(activities))
        self.assertEqual(set(by_name), {".MainActivity", ".OfflineWorldActivity"})
        main = by_name[".MainActivity"]
        self.assertEqual(main.get(NS+"exported"), "true")
        world = by_name[".OfflineWorldActivity"]
        # SD-039's existing private offline activity is not an assistant entry.
        self.assertEqual(world.get(NS+"exported"), "false")
        self.assertEqual(world.get(NS+"enabled"), "${schooldayWorldCutover}")
        self.assertEqual(world.findall("intent-filter"), [])
        self.assertIsNone(world.find("meta-data[@"+NS+"name='android.app.shortcuts']"))
        self.assertEqual(root.findall("./application/activity-alias"), [])
        self.assertEqual(main.get(NS+"launchMode"), "singleTop")
        self.assertEqual(len(main.findall("intent-filter")),1)
        self.assertEqual(main.find("meta-data[@"+NS+"name='android.app.shortcuts']").get(NS+"resource"), "@xml/schoolday_shortcuts")

    def test_inline_inventory_is_narrow(self):
        root = ET.parse(ANDROID / "res/xml/schoolday_shortcuts.xml").getroot()
        capability = root.find("capability")
        self.assertEqual(capability.get(NS+"name"),"actions.intent.OPEN_APP_FEATURE")
        self.assertEqual({s.get(NS+"shortcutId") for s in root.findall("shortcut")},{"schoolday_quiz","schoolday_support"})
        for intent in root.iter("intent"):
            self.assertEqual(intent.get(NS+"action"),"com.schoolday.app.OPEN_FEATURE")
            self.assertEqual(intent.get(NS+"targetPackage"),"com.schoolday.aidilazhar")
            self.assertEqual(intent.get(NS+"targetClass"),"com.schoolday.app.MainActivity")
            self.assertIsNone(intent.get(NS+"data"))
        self.assertEqual(capability.find("intent/parameter").get(NS+"key"),"schoolday_feature")
        self.assertIsNone(capability.findall("intent")[-1].find("parameter"))
        self.assertEqual(len(capability.findall("intent")),2)

    def test_android_route_guards_and_existing_quiz(self):
        folder=ANDROID / "java/com/schoolday/app"
        activity=(folder/"MainActivity.kt").read_text()
        view=(folder/"LiveSchoolday.kt").read_text()
        for s in ["incoming.data!=null","LiveSessionStore.load(this)","setIntent(android.content.Intent(android.content.Intent.ACTION_MAIN))","clearAssistantRequest()"]:
            self.assertIn(s,activity)
        for s in ["if(restoring)return@LaunchedEffect","request.validFor(current","if(!assistantActive||isAppLocked||busy)return@LaunchedEffect","clearAssistantRequest(request)","takeAssistantRequest(request)","LivePilotNavigation.allows(request.destination)","key(session?.token,quizRevision){StartupQuiz(session?.token)}"]:
            self.assertIn(s,view)

    def test_ios_authentication_and_no_side_effects(self):
        ios=ROOT/"apps/ios/Schoolday"
        intents=(ios/"SchooldayAssistantRoutes.swift").read_text()
        view=(ios/"LiveSchooldayView.swift").read_text()
        self.assertEqual(intents.count("authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication"),2)
        self.assertEqual(intents.count("openAppWhenRun = true"),2)
        self.assertIn("return .result()",intents)
        for forbidden in ("liveRequest(", "URLSession", "UserDefaults", "SecItem", "contact", "message.send"):
            self.assertNotIn(forbidden,intents)
        for guard in ("request.valid(for: biometricScope","scenePhase == .active, session != nil, !busy, !showStartupQuiz","!biometricAccess.locked(scope","LivePilotNavigation.allows(request.destination.rawValue)","assistantNavigation.clear(request)"):
            self.assertIn(guard,view)

if __name__ == "__main__":
    unittest.main()
