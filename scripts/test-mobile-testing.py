import importlib.util
from pathlib import Path
import unittest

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

    def test_identifier(self):
        with self.assertRaises(m.Blocked):
            m.identifier("../production")


if __name__ == "__main__":
    unittest.main()
