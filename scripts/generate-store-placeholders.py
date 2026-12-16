#!/usr/bin/env python3
"""Generate clearly marked internal PNG slot templates, never publishable screenshots."""
import argparse
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, PngImagePlugin

ROOT = Path(__file__).resolve().parents[1]
SIZES = {
    "android": {
        "phoneScreenshots": (1080, 1920),
        "sevenInchScreenshots": (1920, 1200),
        "tenInchScreenshots": (2560, 1600),
    },
    "ios": {
        "APP_IPHONE_61": (1206, 2622),
        "APP_IPHONE_65": (1284, 2778),
        "APP_IPHONE_67": (1320, 2868),
        "APP_IPAD_PRO_3GEN_129": (2752, 2064),
    },
}
SCREENS = ("welcome", "registration", "institution-directory", "institution-chat",
           "groups", "assessments", "rankings", "profile")

def generate(output):
    output = output.resolve()
    approved = (ROOT / "store-listing/screenshots").resolve()
    if output == approved or approved in output.parents or output in approved.parents:
        raise ValueError("Placeholder output must be separate from reviewed screenshot tree")
    manifest = json.loads((ROOT / "store-listing/metadata.json").read_text())
    rows = []
    for platform, displays in SIZES.items():
        locales = manifest["androidLocales" if platform == "android" else "iosLocales"]
        for locale in locales:
            for display, (w, h) in displays.items():
                for slot, screen in enumerate(SCREENS, 1):
                    file = output / platform / locale / display / f"placeholder-{slot:02}-{screen}.png"
                    file.parent.mkdir(parents=True, exist_ok=True)
                    im = Image.new("RGB", (w, h), "#f1f2f4")
                    draw = ImageDraw.Draw(im)
                    size = max(24, min(w, h)//21)
                    font = ImageFont.load_default(size=size)
                    small = ImageFont.load_default(size=max(20, size//2))
                    pad = min(w,h)//12
                    draw.rounded_rectangle((pad,pad,w-pad,h-pad),radius=pad//3,fill="white",outline="#222222",width=4)
                    draw.text((w//2,pad*2), "SCHOOLDAY",font=font,fill="#111111",anchor="mm")
                    draw.text((w//2,h//2-size), "PLACEHOLDER",font=font,fill="#b91c1c",anchor="mm")
                    draw.text((w//2,h//2+size), "NOT FOR STORE UPLOAD",font=small,fill="#b91c1c",anchor="mm")
                    draw.text((w//2,h//2+size*3), f"{slot:02} / {screen}",font=small,fill="#111111",anchor="mm")
                    draw.text((w//2,h-pad*2), f"{platform} | {locale} | {w} x {h}",font=small,fill="#555555",anchor="mm")
                    info = PngImagePlugin.PngInfo()
                    info.add_text("schoolday_placeholder", "true")
                    im.save(file, pnginfo=info, optimize=True)
                    rows.append({"platform":platform,"locale":locale,"display":display,"slot":slot,"screen":screen,
                                 "width":w,"height":h,"path":file.relative_to(output).as_posix(),"publishable":False})
    (output / "manifest.json").write_text(json.dumps({"purpose":"internal placeholder only","screenshots":rows},indent=2)+"\n")
    print(f"Generated {len(rows)} internal screenshot placeholders")
if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--output",type=Path,default=ROOT/"store-listing/placeholders")
    generate(parser.parse_args().output)
