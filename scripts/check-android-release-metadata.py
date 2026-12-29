#!/usr/bin/env python3
"""Verify exact-build Android App Bundle diagnostics without uploading anything."""
import argparse
import hashlib
import re
import subprocess
import tempfile
from pathlib import Path
from zipfile import BadZipFile, ZipFile

MAPPING = "BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map"
NATIVE = re.compile(r"[^/]+/lib/([A-Za-z0-9_-]+)/(lib[A-Za-z0-9_.+-]+\.so)$")
SYMBOL = re.compile(r"BUNDLE-METADATA/com\.android\.tools\.build\.debugsymbols/([A-Za-z0-9_-]+)/(lib[A-Za-z0-9_.+-]+\.so)\.(?:sym|dbg)$")


def digest(stream):
    return hashlib.file_digest(stream, "sha256").hexdigest()


def elf(zip_file, entry, directory, name):
    path = directory / name
    with zip_file.open(entry) as src, path.open("wb") as dst:
        while data := src.read(1024 * 1024):
            dst.write(data)
    result = subprocess.run(["readelf", "-W", "-S", "-n", str(path)],
                            capture_output=True, text=True, check=True, timeout=30)
    match = re.search(r"Build ID:\s*([0-9a-f]+)", result.stdout, re.I)
    return (match[1].lower() if match else None,
            bool(re.search(r"\s\.symtab\s", result.stdout)))


def check(bundle, mapping):
    if not mapping.is_file() or not mapping.stat().st_size:
        raise ValueError("R8 mapping output absent")
    # Check at least one actual rename; a blank or identity mapping cannot
    # establish release minification.
    renamed = False
    with mapping.open(encoding="utf-8") as lines:
        for line in lines:
            match = re.fullmatch(r"([^\s]+) -> ([^\s]+):\s*", line)
            if match and match[1] != match[2]:
                renamed = True
                break
    if not renamed:
        raise ValueError("No renamed classes in R8 mapping")
    with ZipFile(bundle) as z, mapping.open("rb") as original:
        names = z.namelist()
        if len(names) != len(set(names)):
            raise ValueError("Duplicate app bundle entries")
        if MAPPING not in names:
            raise ValueError("App bundle lacks R8 mapping metadata")
        with z.open(MAPPING) as embedded:
            if digest(embedded) != digest(original):
                raise ValueError("Embedded R8 mapping differs from this build")
        libs, symbols = {}, {}
        for name in names:
            m = NATIVE.fullmatch(name)
            if m:
                key = m[1], m[2]
                if key in libs:
                    raise ValueError("Ambiguous packaged native library")
                libs[key] = name
            m = SYMBOL.fullmatch(name)
            if m:
                key = m[1], m[2]
                if key in symbols:
                    raise ValueError("Ambiguous native symbol entry")
                symbols[key] = name
        if set(symbols) - set(libs):
            raise ValueError("Native symbol without matching packaged library")
        verified, unavailable_id = 0, 0
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            for key, name in symbols.items():
                lib_id, _ = elf(z, libs[key], directory, "library.so")
                sym_id, has_table = elf(z, name, directory, "symbols.so")
                if not has_table:
                    raise ValueError("Embedded native symbol entry has no symbol table")
                if lib_id and sym_id:
                    if lib_id != sym_id:
                        raise ValueError("Native symbol build ID mismatch")
                    verified += 1
                else:
                    unavailable_id += 1
        missing = set(libs) - set(symbols)
        return len(libs), len(symbols), verified, unavailable_id, len(missing)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    parser.add_argument("mapping", type=Path)
    args = parser.parse_args()
    try:
        total, embedded, verified, unknown_ids, missing = check(args.bundle, args.mapping)
    except (ValueError, OSError, KeyError, BadZipFile, subprocess.SubprocessError):
        raise SystemExit("Android release metadata validation failed; inspect the exact build outputs")
    print("Android R8 mapping embedded and matches this build")
    print(f"Native libraries: {total}; embedded symbols: {embedded}; matching build IDs: {verified}")
    if unknown_ids:
        print(f"Native symbols without comparable build IDs: {unknown_ids}")
    if missing:
        print(f"::warning::{missing} native libraries lack extractable symbol metadata; inspect AGP diagnostics for stripped dependencies. Do not substitute symbols.")
    elif total:
        print("All packaged native libraries have embedded symbol metadata")
    else:
        print("No packaged native libraries require symbol metadata")


if __name__ == "__main__":
    main()
