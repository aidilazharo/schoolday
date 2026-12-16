#!/usr/bin/env python3
"""Find or create an available simulator with native App Store screenshot dimensions."""
import argparse
import json
import re
import subprocess
import sys

MODELS = {
    "APP_IPHONE_61": ("iPhone 17 Pro", "iPhone 16 Pro", "iPhone 15 Pro", "iPhone 14 Pro"),
    "APP_IPHONE_67": ("iPhone 17 Pro Max", "iPhone 16 Pro Max", "iPhone 15 Pro Max", "iPhone 14 Pro Max"),
    "APP_IPAD_PRO_3GEN_129": ("iPad Pro 13-inch (M5)", "iPad Pro 13-inch (M4)", "iPad Pro (12.9-inch) (6th generation)"),
}

def simctl(*args):
    return subprocess.check_output(["xcrun", "simctl", *args], text=True, stderr=subprocess.DEVNULL, timeout=90).strip()

def version(value):
    return tuple(int(n) for n in re.findall(r"\d+", value))

def ensure_simulator(display, preferred, invoke=simctl):
    allowed = MODELS[display]
    if preferred not in allowed:
        raise ValueError("Requested model does not match screenshot display")
    names = (preferred,) + tuple(n for n in allowed if n != preferred)
    devices = json.loads(invoke("list", "devices", "available", "-j"))["devices"]
    ios = sorted((key for key in devices if "iOS-" in key), key=version, reverse=True)
    for name in names:
        for runtime in ios:
            for device in devices[runtime]:
                if device.get("isAvailable") and device.get("name") == name:
                    print("Using available simulator: " + name, file=sys.stderr)
                    return device["udid"]
    types = {d["name"]: d["identifier"] for d in json.loads(invoke("list", "devicetypes", "-j"))["devicetypes"]}
    runtimes = json.loads(invoke("list", "runtimes", "-j"))["runtimes"]
    runtimes = sorted((r for r in runtimes if r.get("isAvailable") and ".iOS-" in r["identifier"]),
                      key=lambda r: version(r.get("version", r["identifier"])), reverse=True)
    for name in names:
        if name not in types:
            continue
        for runtime in runtimes:
            try:
                udid = invoke("create", "Schoolday Store " + name, types[name], runtime["identifier"])
            except (subprocess.SubprocessError, OSError):
                continue
            if re.fullmatch(r"[0-9A-Fa-f-]{36}", udid):
                print("Created simulator: " + name + " / " + runtime["identifier"], file=sys.stderr)
                return udid
    raise ValueError("No available or creatable simulator matches " + display + ". Install a compatible iOS runtime and device type.")

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("display", choices=MODELS)
    p.add_argument("preferred")
    a = p.parse_args()
    try:
        print(ensure_simulator(a.display, a.preferred))
    except (ValueError, KeyError, OSError, subprocess.SubprocessError) as exc:
        print("Screenshot simulator selection failed: " + str(exc), file=sys.stderr)
        sys.exit(1)
