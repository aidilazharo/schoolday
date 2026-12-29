#!/usr/bin/env python3
"""Non-live tests with actual ELF fixtures and synthetic AAB containers."""
import importlib.util
import pathlib
import subprocess
import tempfile
import unittest
from zipfile import ZipFile

SPEC = importlib.util.spec_from_file_location("metadata", pathlib.Path(__file__).with_name("check-android-release-metadata.py"))
M = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(M)


class MetadataTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = pathlib.Path(self.temp.name)
        self.mapping = self.root / "mapping.txt"
        self.mapping.write_text("# compiler: R8\ncom.schoolday.app.Example -> a.b:\n")
        self.bundle = self.root / "example.aab"
        self.lib = self.root / "lib.so"
        self.sym = self.root / "lib.so.sym"
        source = self.root / "fixture.c"
        source.write_text("int sample(void) { return 42; }")
        subprocess.run(["cc", "-g", "-shared", "-fPIC", "-Wl,--build-id", str(source), "-o", str(self.lib)], check=True)
        subprocess.run(["objcopy", "--only-keep-debug", str(self.lib), str(self.sym)], check=True)
        subprocess.run(["strip", "--strip-unneeded", str(self.lib)], check=True)

    def build(self, mapping=True, symbols=True, native=True, wrong_mapping=False):
        with ZipFile(self.bundle, "w") as z:
            if mapping:
                z.writestr(M.MAPPING, b"wrong" if wrong_mapping else self.mapping.read_bytes())
            if native:
                z.write(self.lib, "base/lib/x86_64/libfixture.so")
            if symbols:
                z.write(self.sym, "BUNDLE-METADATA/com.android.tools.build.debugsymbols/x86_64/libfixture.so.sym")

    def test_exact_mapping_and_symbol_build_id(self):
        self.build()
        self.assertEqual(M.check(self.bundle, self.mapping), (1, 1, 1, 0, 0))

    def test_missing_vendor_symbols_are_reported_not_fabricated(self):
        self.build(symbols=False)
        self.assertEqual(M.check(self.bundle, self.mapping), (1, 0, 0, 0, 1))
        self.build(symbols=False, native=False)
        self.assertEqual(M.check(self.bundle, self.mapping), (0, 0, 0, 0, 0))

    def test_missing_wrong_or_identity_mapping_fails(self):
        for kwargs in ({"mapping":False}, {"wrong_mapping":True}):
            self.build(**kwargs)
            with self.assertRaises(ValueError):
                M.check(self.bundle, self.mapping)
        self.mapping.write_text("com.schoolday.Example -> com.schoolday.Example:\n")
        self.build()
        with self.assertRaises(ValueError):
            M.check(self.bundle, self.mapping)

    def test_foreign_symbols_and_orphan_fail(self):
        self.build(native=False)
        with self.assertRaises(ValueError):
            M.check(self.bundle, self.mapping)
        different = self.root / "different.c"
        different.write_text("int different(void) { return 99; }")
        subprocess.run(["cc", "-g", "-shared", "-fPIC", "-Wl,--build-id", str(different), "-o", str(self.sym)], check=True)
        self.build()
        with self.assertRaisesRegex(ValueError, "build ID mismatch"):
            M.check(self.bundle, self.mapping)


if __name__ == "__main__":
    unittest.main()
