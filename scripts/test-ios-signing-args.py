#!/usr/bin/env python3
"""Exercise the real archive command without certificates or Xcode."""
import os
import subprocess
from pathlib import Path

source = Path(__file__).with_name("build-ios-signed.sh").read_text()
start = source.index("push_args=(archive)")
end = source.index('\napp="$work/Schoolday.xcarchive', start)
block = source[start:end]
subprocess.run(["bash", "-n", str(Path(__file__).with_name("build-ios-signed.sh"))], check=True)
for flag in (None, "", "false", "true"):
    env = dict(os.environ)
    env.pop("SCHOOLDAY_IOS_PUSH_ENABLED", None)
    if flag is not None:
        env["SCHOOLDAY_IOS_PUSH_ENABLED"] = flag
    shell = '''set -euo pipefail
work="/tmp/schoolday signing"
APPLE_TEAM_ID=TESTTEAM
name="Test distribution profile"
SCHOOLDAY_VERSION=0.0.1
SCHOOLDAY_BUILD_NUMBER=1
SCHOOLDAY_API_URL=https://api.schoolday.my
xcodebuild() { printf '%s\\n' "$@"; }
''' + block
    args = subprocess.check_output(["bash", "-c", shell], env=env, text=True).splitlines()
    assert args.count("archive") == 1 and args[-1] == "archive", args
    assert ("CODE_SIGN_ENTITLEMENTS=Schoolday-Push.entitlements" in args) == (flag == "true"), args
    assert "PROVISIONING_PROFILE_SPECIFIER=Test distribution profile" in args, args
    assert "/tmp/schoolday signing/Schoolday.xcarchive" in args, args
    assert "CODE_SIGN_STYLE=Manual" in args, args
    print(f"PASS: push flag {flag!r}")
