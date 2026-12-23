#!/usr/bin/env python3
"""Read-only check that production cannot deploy untested main via Autodeploy."""
import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("release_reconcile", ROOT / "scripts/reconcile-digitalocean.py")
reconcile = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reconcile)


def isolated(app, kind):
    if not isinstance(app, dict):
        return False
    spec = app.get("spec")
    if not reconcile.source_component(spec, kind):
        return False
    # Check every GitHub-sourced component, not just the expected component.
    # Missing deploy_on_push represents false in DigitalOcean's JSON response.
    for key in ("services", "static_sites", "workers", "jobs", "functions"):
        components = spec.get(key, [])
        if not isinstance(components, list):
            return False
        for component in components:
            if not isinstance(component, dict):
                return False
            github = component.get("github")
            if github is not None and not isinstance(github, dict):
                return False
            if github and github.get("repo") == reconcile.REPO and github.get("branch") == "main":
                if github.get("deploy_on_push", False) is not False:
                    return False
    return True


def main():
    for kind, item in reconcile.watch.APPS.items():
        try:
            app = reconcile.watch.release_app(item[0])
            if not isolated(app, kind):
                print(f"Schoolday release isolation: {kind} Autodeploy disabled status unverified")
                return 1
        except (OSError, ValueError, TypeError, AttributeError, KeyError):
            print(f"Schoolday release isolation: {kind} inventory unavailable")
            return 1
    print("Schoolday release isolation: PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
