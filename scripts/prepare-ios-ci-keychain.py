#!/usr/bin/env python3
"""Prepare simulated Keychain entitlements for unsigned Debug simulator builds.

Simulator entitlements belong in Mach-O sections, not the host macOS code
signature. Never re-sign an app or request a real Apple signing identity.
"""
import os
from pathlib import Path
import plistlib
import subprocess

BUNDLE = "com.schoolday.aidilazhar"
FIXTURE_ID = "SCHOOLTEST." + BUNDLE


def prepare(env):
    required = {
        "PLATFORM_NAME": "iphonesimulator",
        "CONFIGURATION": "Debug",
        "CODE_SIGNING_ALLOWED": "NO",
        "PRODUCT_BUNDLE_IDENTIFIER": BUNDLE,
        "WRAPPER_NAME": "Schoolday.app",
    }
    if any(env.get(key) != value for key, value in required.items()):
        return False
    if not env.get("TARGET_TEMP_DIR") or not env.get("DERIVED_FILE_DIR"):
        return False
    target = Path(env["TARGET_TEMP_DIR"]).resolve()
    folder = Path(env["DERIVED_FILE_DIR"]).resolve()
    if (target.name != "Schoolday.build" or target.parent.name != "Debug-iphonesimulator" or
            folder != target / "DerivedSources"):
        return False
    folder.mkdir(parents=True, exist_ok=True)
    xml = folder / "Schoolday-Simulated.xcent"
    der = folder / "Schoolday-Simulated.xcent.der"
    roundtrip = folder / "Schoolday-Simulated.roundtrip.plist"
    files = (xml, der, roundtrip)
    if any(path.is_symlink() or (path.exists() and not path.is_file()) for path in files):
        raise ValueError("Unexpected simulator entitlement output")
    entitlements = {
        "application-identifier": FIXTURE_ID,
        "keychain-access-groups": [FIXTURE_ID],
        "get-task-allow": True,
    }
    try:
        xml.write_bytes(plistlib.dumps(entitlements))
        subprocess.run(["/usr/bin/derq", "query", "-f", "xml", "-i", str(xml),
                        "-o", str(der), "--raw"], check=True)
        subprocess.run(["/usr/bin/derq", "query", "-i", str(der),
                        "-o", str(roundtrip), "--xml"], check=True)
        if not der.stat().st_size or plistlib.loads(roundtrip.read_bytes()) != entitlements:
            raise ValueError("Simulator DER does not match the synthetic test identity")
    except Exception:
        for path in files:
            path.unlink(missing_ok=True)
        raise
    roundtrip.unlink()
    print("Prepared disposable iOS simulator Keychain fixture entitlement sections")
    return True


if __name__ == "__main__":
    prepare(os.environ)
