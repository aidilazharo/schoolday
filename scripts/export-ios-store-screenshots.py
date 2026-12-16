#!/usr/bin/env python3
"""Export named native XCTest screenshots as reviewed-media candidates, never resize."""
import argparse
import importlib.util
import json
from pathlib import Path
from PIL import Image

spec = importlib.util.spec_from_file_location("media", Path(__file__).with_name("store-media.py"))
media = importlib.util.module_from_spec(spec)
spec.loader.exec_module(media)
EXPECTED = ("01-welcome", "02-registration")

def export(source, output, display):
    manifest = json.loads((source / "manifest.json").read_text())
    found = {}
    for test in manifest:
        for attachment in test.get("attachments", []):
            label = attachment.get("suggestedHumanReadableName", "")
            for name in EXPECTED:
                if "schoolday-store-" + name not in label:
                    continue
                if attachment.get("isAssociatedWithFailure") or name in found:
                    raise ValueError("Failed or duplicate screenshot: " + name)
                filename = attachment["exportedFileName"]
                if Path(filename).name != filename:
                    raise ValueError("Invalid attachment path")
                found[name] = source / filename
    if set(found) != set(EXPECTED):
        raise ValueError("Expected both actual native screen captures")
    target = output / "ios" / "en-GB" / display
    target.mkdir(parents=True, exist_ok=True)
    for name, path in sorted(found.items()):
        with Image.open(path) as raw:
            if raw.format != "PNG" or raw.size not in media.APPLE_SIZES[display]:
                raise ValueError(f"Invalid native screenshot resolution: {display} {raw.size}")
            w, h = raw.size
            if (display.startswith("APP_IPAD") and w <= h) or (display.startswith("APP_IPHONE") and w >= h):
                raise ValueError("Unexpected device orientation")
            raw.convert("RGB").save(target / (name + ".png"), optimize=True)
    print("Captured", display, "— review actual images before committing")

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("display", choices=media.APPLE_SIZES)
    args = parser.parse_args()
    export(args.source, args.output, args.display)
