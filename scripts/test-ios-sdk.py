#!/usr/bin/env python3
"""Portable tests for iOS artifact SDK checks (no signing credentials needed)."""
import importlib.util
import os
import plistlib
import tempfile
import unittest
import zipfile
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

if __name__ == "__main__":
    unittest.main()
