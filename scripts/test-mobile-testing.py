import importlib.util
from pathlib import Path
import unittest
from datetime import datetime, timezone, timedelta

spec = importlib.util.spec_from_file_location("manager", Path(__file__).with_name("manage-mobile-testing.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


def track(code, status="completed"):
    return {"releases": [{"versionCodes": [str(code)], "status": status, "releaseNotes": [{"language": "en-US", "text": "Beta"}]}]}


class PromotionTests(unittest.TestCase):
    def test_promotes_only_completed_latest(self):
        self.assertEqual(m.promote_payload(track(8), track(7), 8, "alpha")["releases"][0]["versionCodes"], ["8"])

    def test_noop(self):
        self.assertIsNone(m.promote_payload(track(8), track(8), 8, "beta"))

    def test_no_production(self):
        with self.assertRaises(m.Blocked):
            m.promote_payload(track(8), {}, 8, "production")

    def test_no_downgrade(self):
        with self.assertRaises(m.Blocked):
            m.promote_payload(track(8), track(9), 8, "beta")

    def test_no_draft_override(self):
        with self.assertRaises(m.Blocked):
            m.promote_payload(track(8), track(7, "draft"), 8, "alpha")

    def test_no_uncompleted_source(self):
        with self.assertRaises(m.Blocked):
            m.promote_payload(track(8, "draft"), {}, 8, "alpha")

    def test_open_requires_completed_closed_source(self):
        with self.assertRaises(m.Blocked):
            m.promote_payload(track(8, "inProgress"), {}, 8, "beta")

    def test_preserves_release_notes(self):
        result = m.promote_payload(track(8), track(7), 8, "alpha")
        self.assertEqual(result["releases"][0]["releaseNotes"], track(8)["releases"][0]["releaseNotes"])

    def test_retention_age_and_successor(self):
        now = datetime(2026, 12, 15, tzinfo=timezone.utc)
        def build(i, age, expired=False):
            return {"id": str(i), "attributes": {"uploadedDate": (now - timedelta(hours=age)).isoformat(),
                    "processingState": "VALID", "expired": expired}}
        successor = build(3, 1)
        self.assertTrue(m.retention_candidate(build(1, 25), successor, now))
        self.assertFalse(m.retention_candidate(build(2, 23), successor, now))
        self.assertFalse(m.retention_candidate(successor, successor, now))
        self.assertFalse(m.retention_candidate(build(1, 25, True), successor, now))
        self.assertFalse(m.retention_candidate(build(4, 0), successor, now))

    def test_marker_selection(self):
        a, b = "a" * 40, "b" * 40
        prefix = "refs/tags/schoolday-published/android/"
        rows = [prefix + "v0.0.427/" + a + " " + a,
                prefix + "v0.0.428/" + b + " " + b]
        self.assertEqual(m.marker_versions("android", rows, lambda _: True), 428)
        with self.assertRaises(m.Blocked):
            m.marker_versions("android", rows, lambda _: False)
        with self.assertRaises(m.Blocked):
            m.marker_versions("android", [prefix + "v0.0.427/" + a + " " + b], lambda _: True)

    def test_identifier(self):
        with self.assertRaises(m.Blocked):
            m.identifier("../production")


if __name__ == "__main__":
    unittest.main()
