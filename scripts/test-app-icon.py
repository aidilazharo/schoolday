"""Offline checks for the committed iOS launcher artwork and store generator."""
import hashlib
from pathlib import Path
import subprocess
import sys
import unittest
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
IOS = ROOT / "apps/ios/Schoolday/Assets.xcassets/AppIcon.appiconset/AppIcon.png"
PLAY = ROOT / "store-listing/generated/icon.png"

def glyph_width(image):
    x0, _, x1, _ = image.convert("L").point(lambda value: 255 if value >= 128 else 0).getbbox()
    return (x1 - x0) / image.width

class AppIconTests(unittest.TestCase):
    def test_ios_opaque_and_optically_sized(self):
        with Image.open(IOS) as image:
            self.assertEqual((image.mode, image.size), ("RGB", (1024, 1024)))
            self.assertTrue(.745 <= glyph_width(image) <= .755)
            self.assertTrue(all(image.getpixel(pt) == (0,0,0) for pt in
                                ((0,0),(1023,0),(0,1023),(1023,1023))))

    def test_ordinary_generation_preserves_committed_icon_and_play_scale(self):
        before = hashlib.sha256(IOS.read_bytes()).digest()
        subprocess.run([sys.executable, str(ROOT / "scripts/generate-app-icon.py")],
                       check=True, cwd=ROOT)
        self.assertEqual(hashlib.sha256(IOS.read_bytes()).digest(), before)
        with Image.open(PLAY) as image:
            self.assertEqual(image.size, (512, 512))
            self.assertTrue(.620 <= glyph_width(image) <= .635)

if __name__ == "__main__":
    unittest.main()
