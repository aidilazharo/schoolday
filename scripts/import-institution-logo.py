"""Import reviewed institution artwork into both existing offline logo bundles.

Use --fetch-known for the fixed, reviewed official image URLs, or --id and
--file for locally reviewed and authorized artwork. Never fetch user URLs.
"""
import argparse
import base64
import io
import json
import re
import urllib.request
from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
SHARED = ROOT / "shared/branding/source-logos.json"
WEB = ROOT / "apps/app/branding/source-logos.json"
MAX_BYTES = 5 * 1024 * 1024
Image.MAX_IMAGE_PIXELS = 16_000_000

def catalogue_ids():
    data = json.loads((ROOT / "apps/api/src/malaysia-institutions.json").read_text())
    mrsm = json.loads((ROOT / "apps/api/src/malaysia-mrsm.json").read_text())
    return {row[0] for row in data["schools"] + data["universities"] + mrsm["schools"]} | {
        "my-sk-cyberjaya","my-smk-cyberjaya","my-sk-jerantut","my-um","my-uia","my-unikl","my-perdana","my-upm"
    }

def encode(raw, size):
    if len(raw) > MAX_BYTES:
        raise ValueError("Artwork exceeds size limit")
    with Image.open(io.BytesIO(raw)) as opened:
        if opened.format not in {"PNG", "JPEG", "WEBP"}:
            raise ValueError("Unsupported image format")
        opened.load()
        image = ImageOps.exif_transpose(opened).convert("RGBA")
        image.thumbnail((size[0]-8,size[1]-8), Image.Resampling.LANCZOS)
        canvas = Image.new("RGB",size,"white")
        canvas.paste(image,((size[0]-image.width)//2,(size[1]-image.height)//2),image)
        out = io.BytesIO()
        canvas.save(out,format="JPEG",quality=95,subsampling=0)
        return base64.b64encode(out.getvalue()).decode("ascii")

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch-known",action="store_true")
    parser.add_argument("--id")
    parser.add_argument("--file",type=Path)
    args=parser.parse_args()
    if args.fetch_known == bool(args.id or args.file) or (not args.fetch_known and not (args.id and args.file)):
        parser.error("Use --fetch-known OR --id ID --file FILE")
    pack=json.loads(SHARED.read_text())
    if pack != json.loads(WEB.read_text()):
        raise ValueError("Existing logo bundles differ")
    ids=catalogue_ids()
    size=(pack["width"],pack["height"])
    if args.fetch_known:
        registry=json.loads((ROOT / "shared/branding/institution-logo-sources.json").read_text())["sources"]
        pending={}
        for key, item in registry.items():
            if key in pack["logos"]:
                continue
            if key not in ids:
                raise ValueError("Unknown institution ID: "+key)
            request=urllib.request.Request(item["image"],headers={"User-Agent":"Schoolday institution artwork importer"})
            with urllib.request.urlopen(request,timeout=20) as response:
                if not response.geturl().startswith("https://"):
                    raise ValueError("HTTPS required")
                pending[key]=encode(response.read(MAX_BYTES+1),size)
    else:
        if args.id not in ids or not re.fullmatch(r"my-[a-z0-9_-]+",args.id):
            raise ValueError("Unknown institution ID")
        with args.file.open("rb") as source:
            pending={args.id:encode(source.read(MAX_BYTES+1),size)}
    if not pending:
        print("No missing reviewed logos")
        return
    pack["logos"].update(pending)
    data=json.dumps(pack,indent=2)+"\n"
    SHARED.write_text(data)
    WEB.write_text(data)
    print("Imported:",", ".join(pending))

if __name__=="__main__":
    main()
