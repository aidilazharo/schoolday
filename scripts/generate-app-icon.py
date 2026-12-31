"""Generate native and Google Play icons from the shared vector design."""
from pathlib import Path
import sys
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
# Render the canonical SVG contours; preserve the approved black square and white dots.
import re
import xml.etree.ElementTree as ET
S = 40
svg = ET.parse(ROOT / "shared/branding/schoolday-icon.svg").getroot()
ns = "{http://www.w3.org/2000/svg}"
outline = svg.find(ns + "path").attrib["d"]

def render_icon(scale=1.0):
    # Keep the approved geometry and scale about the canvas centre.
    # iOS uses a larger 75%-width glyph; the Google Play artwork is unchanged.
    def coordinate(value):
        return (50 + (value - 50) * scale) * S
    im = Image.new("RGB", (100*S,100*S), "#000000")
    d = ImageDraw.Draw(im)
    for index, contour in enumerate(re.findall(r"M([^Z]+)Z", outline)):
        points = [(round(coordinate(float(x))),round(coordinate(float(y)))) for x,y in re.findall(r"([0-9.]+),([0-9.]+)",contour)]
        d.polygon(points,fill="#FFFFFF" if index == 0 else "#000000")
    for circle in svg.findall(ns + "circle"):
        x,y,r = (float(circle.attrib[k]) for k in ("cx","cy","r"))
        d.ellipse((coordinate(x-r),coordinate(y-r),coordinate(x+r),coordinate(y+r)),fill="#FFFFFF")
    icon = im.resize((1024,1024),Image.Resampling.LANCZOS)
    assert icon.mode=="RGB" and icon.size==(1024,1024)
    return icon

icon = render_icon(1.2)
dest=ROOT/"apps/ios/Schoolday/Assets.xcassets/AppIcon.appiconset/AppIcon.png"
dest.parent.mkdir(parents=True,exist_ok=True)
# The committed iOS icon is the release asset. Ordinary logo/store generation
# must not rewrite it (PNG encoders can produce different bytes across hosts).
# Fresh build contexts without the asset may generate it; deliberate branding
# changes can explicitly refresh it and commit the result.
if not dest.exists() or "--refresh-ios" in sys.argv[1:]:
    icon.save(dest,format="PNG",optimize=True)
    print("Generated opaque 1024px Schoolday app icon")
else:
    with Image.open(dest) as existing:
        if existing.size != (1024,1024) or existing.convert("RGBA").getchannel("A").getextrema() != (255,255):
            raise ValueError("Committed iOS icon must be opaque 1024x1024; review branding asset")
        existing.load()
        if existing.convert("RGB").getpixel((0,0)) != (0,0,0):
            raise ValueError("Committed iOS icon does not match approved black background; refresh and commit it")
    print("Preserved committed iOS app icon")
play=ROOT/"store-listing/generated/icon.png"
play.parent.mkdir(parents=True,exist_ok=True)
render_icon().resize((512,512),Image.Resampling.LANCZOS).convert("RGBA").save(play,format="PNG",optimize=True)
assert play.stat().st_size <= 1024*1024
print("Generated 512px Google Play icon")
