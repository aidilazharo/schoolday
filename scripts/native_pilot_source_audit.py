#!/usr/bin/env python3
"""Opt-in native pilot source audit, not a build or runtime verification."""

import argparse
from pathlib import Path
from runpy import run_path

CHECKOUT = Path(__file__).resolve().parents[1]
# Reuse the established marker policy without changing the release checker.
_legacy = run_path(str(Path(__file__).with_name("test-native-pilot-scope.py")))
_deferred_controls = _legacy["deferred_controls"]
_legacy_boundary = _legacy["LEGACY_ANDROID_BOUNDARY"]

ANDROID = Path("apps/android/app/src")
ANDROID_CANONICAL = ANDROID / "main/java/com/schoolday/app"
IOS = Path("apps/ios")
IOS_MAIN = IOS / "Schoolday"
EXEMPT = {
    *(ANDROID_CANONICAL / name for name in _legacy["ANDROID_DEMO"]),
    *(IOS_MAIN / name for name in _legacy["IOS_DEMO"]),
}
MAIN_ACTIVITY = ANDROID_CANONICAL / "MainActivity.kt"

# Source directories declared by project.yml, live-activity-target.yml and
# project-communication.yml. The communication target's shared
# InstitutionLogoData.swift is already covered by IOS_MAIN.
IOS_SOURCES = (
    IOS_MAIN,
    IOS / "LiveActivityShared",
    IOS / "SchooldayLiveActivityWidget",
    IOS / "SchooldayNotificationService",
)
SOURCE_ROOTS = [
    (ANDROID / "main/java", True, {".kt", ".java"}),
    (ANDROID / "main/kotlin", False, {".kt", ".java"}),
    (ANDROID / "release/java", False, {".kt", ".java"}),
    (ANDROID / "release/kotlin", False, {".kt", ".java"}),
    *((path, True, {".swift"}) for path in IOS_SOURCES),
]


def audit_sources(root: Path) -> list[str]:
    """Return sorted, checkout-relative diagnostics for covered source roots."""
    root = root.resolve()
    problems = []
    for relative_dir, required, suffixes in SOURCE_ROOTS:
        directory = root / relative_dir
        if not directory.is_dir():
            if required:
                problems.append(
                    f"Missing required native source directory: {relative_dir.as_posix()}"
                )
            continue
        if not directory.resolve().is_relative_to(root):
            problems.append(
                f"Native source directory is outside checkout: {relative_dir.as_posix()}"
            )
            continue
        for path in sorted(directory.rglob("*")):
            relative = path.relative_to(root)
            if path.suffix not in suffixes or not path.is_file() or relative in EXEMPT:
                continue
            if not path.resolve().is_relative_to(root):
                problems.append(f"Native source is outside checkout: {relative.as_posix()}")
                continue
            try:
                source = path.read_text(encoding="utf-8")
            except (OSError, UnicodeError):
                problems.append(f"Cannot read native source as UTF-8: {relative.as_posix()}")
                continue
            if relative == MAIN_ACTIVITY:
                source = _legacy_boundary.split(source, maxsplit=1)[0]
            for marker in sorted(set(_deferred_controls(source))):
                problems.append(
                    f"{relative.as_posix()}: deferred native pilot source marker: {marker}"
                )
    return sorted(problems)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=CHECKOUT, help="Checkout to audit")
    problems = audit_sources(parser.parse_args().root)
    if problems:
        parser.exit(1, "\n".join(problems) + "\n")
    print("Native pilot source audit passed for the covered source directories only.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
