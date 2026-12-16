"""Load only reviewed native screenshot assets from the repository; no placeholders."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1] / "store-listing/screenshots"
APPLE_SIZES = {"APP_IPHONE_67": {(1320,2868),(1290,2796),(1260,2736)},
               "APP_IPHONE_61": {(1179,2556),(1206,2622)},
               "APP_IPHONE_65": {(1284,2778),(1242,2688)},
               "APP_IPAD_PRO_3GEN_129": {(2064,2752),(2048,2732),(2752,2064),(2732,2048)}}
ANDROID_TYPES = {"phoneScreenshots", "sevenInchScreenshots", "tenInchScreenshots"}

def load(platform, manifest):
    base = ROOT / platform
    result = {}
    if not base.exists():
        print(f"{platform}: no reviewed native screenshots supplied; existing screenshots preserved")
        return result
    from PIL import Image
    locales = manifest["androidLocales" if platform == "android" else "iosLocales"]
    for locale_dir in sorted(base.iterdir()):
        if not locale_dir.is_dir():
            continue
        if locale_dir.name not in locales:
            raise ValueError("Unknown screenshot locale")
        for folder in sorted(locale_dir.iterdir()):
            if not folder.is_dir():
                continue
            kind = folder.name
            if kind not in (ANDROID_TYPES if platform == "android" else APPLE_SIZES):
                raise ValueError("Unknown screenshot display type")
            files = sorted(folder.glob("*.png"))
            if not files:
                continue
            if not (2 <= len(files) <= 8 if platform == "android" else 1 <= len(files) <= 10):
                raise ValueError("Invalid screenshot count")
            rows = []
            for file in files:
                if not re.fullmatch(r"[0-9]{2}-[a-z0-9-]+\.png", file.name) or file.is_symlink():
                    raise ValueError("Invalid screenshot filename")
                with Image.open(file) as im:
                    if im.info.get("schoolday_placeholder") or "placeholder" in file.name.lower():
                        raise ValueError("Internal placeholder cannot be published")
                    if im.format != "PNG" or im.mode != "RGB":
                        raise ValueError("Screenshots must be opaque RGB PNG")
                    w, h = im.size
                    if platform == "android":
                        if not (320 <= w <= h <= 3840 and h <= 2*w):
                            raise ValueError("Invalid Google Play screenshot dimensions")
                    elif (w,h) not in APPLE_SIZES[kind]:
                        raise ValueError("Invalid App Store screenshot dimensions")
                    im.verify()
                raw = file.read_bytes()
                if len(raw) > 20*1024*1024:
                    raise ValueError("Screenshot exceeds size budget")
                rows.append((file.name, raw))
            result.setdefault(locale_dir.name, {})[kind] = rows
    if not result:
        print(f"{platform}: no reviewed native screenshots supplied; existing screenshots preserved")
    return result
