#!/usr/bin/env python3
"""Capture the visible native app on a connected test device or simulator."""
import argparse
import io
from pathlib import Path
import re
import subprocess
from PIL import Image

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("platform", choices=["android", "ios"])
parser.add_argument("locale")
parser.add_argument("display")
parser.add_argument("name", help="e.g. 01-community-chats")
parser.add_argument("--device", help="ADB serial or iOS simulator UDID")
parser.add_argument("--confirm-fictional-data", action="store_true", required=True)
args = parser.parse_args()
if not re.fullmatch(r"[a-z]{2}(?:-[A-Z]{2})?", args.locale) or not re.fullmatch(r"[0-9]{2}-[a-z0-9-]+", args.name):
    parser.error("Invalid locale or screenshot name")
import importlib.util
spec = importlib.util.spec_from_file_location("media", root/"scripts/store-media.py")
media = importlib.util.module_from_spec(spec)
spec.loader.exec_module(media)
if args.display not in (media.ANDROID_TYPES if args.platform == "android" else media.APPLE_SIZES):
    parser.error("Invalid display type")
if args.platform == "android":
    command = ["adb"] + (["-s", args.device] if args.device else [])
    focus = subprocess.check_output(command + ["shell", "dumpsys", "activity", "activities"], text=True)
    if not any("com.schoolday.aidilazhar" in line for line in focus.splitlines() if "ResumedActivity" in line or "mResumedActivity" in line):
        parser.error("Open Schoolday on the Android device before capturing")
    raw = subprocess.check_output(command + ["exec-out", "screencap", "-p"])
else:
    import tempfile
    with tempfile.TemporaryDirectory() as directory:
        temporary = Path(directory)/"screen.png"
        subprocess.run(["xcrun", "simctl", "io", args.device or "booted", "screenshot", str(temporary)], check=True)
        raw = temporary.read_bytes()
im = Image.open(io.BytesIO(raw)).convert("RGB")
w,h = im.size
if args.platform == "android" and not (320 <= w <= h <= 3840 and h <= 2*w):
    parser.error("Use an Android portrait emulator at 1080 x 1920 or other accepted dimensions")
if args.platform == "ios" and (w,h) not in media.APPLE_SIZES[args.display]:
    parser.error("Use a supported iPhone or iPad simulator resolution")
dest = root/"store-listing/screenshots"/args.platform/args.locale/args.display/(args.name+".png")
dest.parent.mkdir(parents=True, exist_ok=True)
im.save(dest, format="PNG", optimize=True)
print("Captured", dest.relative_to(root), "— inspect for personal data and accuracy before committing")
