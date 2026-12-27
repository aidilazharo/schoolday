#!/usr/bin/env python3
"""Portable tests for iOS artifact SDK checks (no signing credentials needed)."""
import importlib.util
import os
import plistlib
import tempfile
import unittest
import zipfile
import subprocess
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("ios_sdk", Path(__file__).with_name("ios-sdk.py"))
sdk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sdk)

def info(version="27.2"):
    return {"DTSDKName":"iphoneos"+version, "DTPlatformName":"iphoneos",
            "CFBundleIdentifier":sdk.BUNDLE, "CFBundleShortVersionString":"0.0.123",
            "CFBundleVersion":"123"}

class SDKTests(unittest.TestCase):
    def test_rejects_older_sdk(self):
        with self.assertRaisesRegex(ValueError, "ITMS-90725"):
            sdk.validate_plist(info("26.5"))

    def test_accepts_new_sdk_and_matching_release(self):
        with patch.dict(os.environ, {"SCHOOLDAY_VERSION":"0.0.123", "SCHOOLDAY_BUILD_NUMBER":"123"}):
            self.assertEqual(sdk.validate_plist(info()), "iphoneos27.2")

    def test_rejects_simulator_missing_and_wrong_bundle(self):
        for change in ({"DTSDKName":"iphonesimulator27.2"}, {"DTSDKName":None},
                       {"DTPlatformName":"iphonesimulator"}, {"CFBundleIdentifier":"wrong"}):
            with self.subTest(change=change):
                with self.assertRaises(ValueError):
                    sdk.validate_plist({**info(), **change})

    def test_mismatched_release(self):
        with patch.dict(os.environ, {"SCHOOLDAY_VERSION":"0.0.124", "SCHOOLDAY_BUILD_NUMBER":"124"}):
            with self.assertRaisesRegex(ValueError, "release version mismatch"):
                sdk.validate_plist(info())

    def test_ipa_artifact(self):
        with tempfile.TemporaryDirectory() as work, patch.dict(os.environ, {"SCHOOLDAY_VERSION":"0.0.123", "SCHOOLDAY_BUILD_NUMBER":"123"}):
            path = Path(work) / "fixture.ipa"
            for v in ("27.2","26.5"):
                with zipfile.ZipFile(path, "w") as z:
                    z.writestr("Payload/Schoolday.app/Info.plist", plistlib.dumps(info(v)))
                if v == "27.2":
                    sdk.validate(path)
                else:
                    with self.assertRaises(ValueError):
                        sdk.validate(path)

    def test_old_toolchain(self):
        with patch.object(sdk, "run", side_effect=["Xcode 26.5\nBuild version 17F42","26.5"]):
            with self.assertRaises(ValueError):
                sdk.toolchain()

    def test_new_toolchain(self):
        with patch.object(sdk, "run", side_effect=["Xcode 27.2\nBuild version 27B52","27.2"]):
            self.assertEqual(sdk.toolchain(), ((27,2),(27,2)))

class SimulatorKeychainTests(unittest.TestCase):
    def setUp(self):
        spec = importlib.util.spec_from_file_location("simulator_keychain", Path(__file__).with_name("prepare-ios-ci-keychain.py"))
        self.helper = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.helper)

    def fixture(self, work):
        target = Path(work) / "Schoolday.build/Debug-iphonesimulator/Schoolday.build"
        folder = target / "DerivedSources"
        folder.mkdir(parents=True)
        env = {"PLATFORM_NAME":"iphonesimulator", "CONFIGURATION":"Debug",
            "CODE_SIGNING_ALLOWED":"NO", "PRODUCT_BUNDLE_IDENTIFIER":"com.schoolday.aidilazhar",
            "WRAPPER_NAME":"Schoolday.app", "TARGET_TEMP_DIR":str(target), "DERIVED_FILE_DIR":str(folder)}
        return env, folder

    def test_refuses_to_touch_non_fixture_builds(self):
        with tempfile.TemporaryDirectory() as work:
            env, folder = self.fixture(work)
            for change in ({"PLATFORM_NAME":"iphoneos"}, {"CONFIGURATION":"Release"},
                    {"CODE_SIGNING_ALLOWED":"YES"}, {"PRODUCT_BUNDLE_IDENTIFIER":"other"},
                    {"WRAPPER_NAME":"SchooldayTests.xctest"}, {"DERIVED_FILE_DIR":str(folder.parent)}):
                with self.subTest(change=change), patch.object(self.helper.subprocess, "run") as run:
                    self.assertFalse(self.helper.prepare({**env, **change}))
                    run.assert_not_called()
                    self.assertEqual(list(folder.iterdir()), [])

    def test_emits_only_synthetic_simulated_entitlements_and_der_round_trip(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work) / "actual"
            root.mkdir()
            alias = Path(work) / "runner-alias"
            alias.symlink_to(root, target_is_directory=True)
            env, folder = self.fixture(alias)
            folder = folder.resolve()
            expected = {"application-identifier":"SCHOOLTEST.com.schoolday.aidilazhar",
                        "keychain-access-groups":["SCHOOLTEST.com.schoolday.aidilazhar"],
                        "get-task-allow":True}
            def fake_run(args, **kwargs):
                self.assertEqual(args[:2], ["/usr/bin/derq", "query"])
                self.assertTrue(kwargs["check"])
                inp = Path(args[args.index("-i")+1])
                out = Path(args[args.index("-o")+1])
                self.assertEqual(inp.parent, folder)
                self.assertEqual(out.parent, folder)
                if "--raw" in args:
                    self.assertEqual(plistlib.loads(inp.read_bytes()), expected)
                    out.write_bytes(b"synthetic-test-der")
                else:
                    self.assertIn("--xml", args)
                    self.assertEqual(inp.read_bytes(), b"synthetic-test-der")
                    out.write_bytes(plistlib.dumps(expected))
                return subprocess.CompletedProcess(args, 0)
            with patch.object(self.helper.subprocess, "run", side_effect=fake_run) as run:
                self.assertTrue(self.helper.prepare(env))
                self.assertEqual(run.call_count, 2)
            self.assertEqual(plistlib.loads((folder / "Schoolday-Simulated.xcent").read_bytes()), expected)
            self.assertEqual((folder / "Schoolday-Simulated.xcent.der").read_bytes(), b"synthetic-test-der")
            self.assertEqual(len(list(folder.iterdir())), 2)

    def test_mismatched_der_fails_closed(self):
        with tempfile.TemporaryDirectory() as work:
            env, folder = self.fixture(work)
            def fake_run(args, **kwargs):
                out = Path(args[args.index("-o")+1])
                out.write_bytes(b"der" if "--raw" in args else plistlib.dumps({}))
                return subprocess.CompletedProcess(args, 0)
            with patch.object(self.helper.subprocess, "run", side_effect=fake_run):
                with self.assertRaisesRegex(ValueError, "synthetic"):
                    self.helper.prepare(env)
            self.assertEqual(list(folder.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
