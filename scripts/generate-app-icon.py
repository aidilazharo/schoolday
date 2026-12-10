"""Generate native and Google Play icons from the shared vector design."""
from pathlib import Path
import sys
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
# Draw at 4x, then antialias. Coordinates match shared/branding/schoolday-icon.svg.
S = 40
im = Image.new("RGB", (100*S,100*S), "#12352F")
d = ImageDraw.Draw(im)
def polygon(points, color):
    d.polygon([(round(x*S),round(y*S)) for x,y in points],fill=color)
def curve(p0,p1,p2):
    return [((1-t)**2*p0[0]+2*(1-t)*t*p1[0]+t*t*p2[0],(1-t)**2*p0[1]+2*(1-t)*t*p1[1]+t*t*p2[1]) for t in [i/24 for i in range(25)]]
white="#F6F9F4"
polygon(curve((21,29),(35,26),(47,35))+[(47,70)]+curve((47,70),(35,61),(21,64)),white)
polygon(curve((53,35),(65,26),(79,29))+[(79,64)]+curve((79,64),(65,61),(53,70)),white)
for a,b in [((28,39),(39,41)),((28,47),(39,49)),((61,41),(72,39)),((61,49),(72,47))]:
    d.line([(int(x*S),int(y*S)) for x,y in [a,b]],fill="#12352F",width=3*S)
    for x,y in [a,b]:
        d.ellipse(((x-1.5)*S,(y-1.5)*S,(x+1.5)*S,(y+1.5)*S),fill="#12352F")
d.rounded_rectangle((34*S,58*S,80*S,85*S),radius=9*S,fill="#8DF0C2")
polygon([(51,83),(61,83),(51,92)],"#8DF0C2")
for x in [48,57,66]:
    d.ellipse(((x-3)*S,68*S,(x+3)*S,74*S),fill="#12352F")
icon=im.resize((1024,1024),Image.Resampling.LANCZOS)
assert icon.mode=="RGB" and icon.size==(1024,1024)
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
    print("Preserved committed iOS app icon")
play=ROOT/"store-listing/generated/icon.png"
play.parent.mkdir(parents=True,exist_ok=True)
icon.resize((512,512),Image.Resampling.LANCZOS).convert("RGBA").save(play,format="PNG",optimize=True)
assert play.stat().st_size <= 1024*1024
print("Generated 512px Google Play icon")
