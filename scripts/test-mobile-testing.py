import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch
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

    def test_ios_receipt_maps_marketing_to_exact_apple_build(self):
        a,b="a"*40,"b"*40
        p="refs/tags/schoolday-published/ios/"
        q="refs/tags/schoolday-ios-build/"
        publications=[p+"v0.0.460/"+a+" "+a,p+"v0.0.461/"+b+" "+b]
        receipts=[q+"v0.0.461/build-1561.1/"+b+" "+b,
                  q+"v0.0.461/build-1561.2/"+b+" "+b,
                  q+"v0.0.462/build-1562.1/"+b+" "+b] # no publication marker yet
        self.assertEqual(m.ios_build_receipt(publications,receipts,lambda _:True),("1561.2","0.0.461"))
        with self.assertRaises(m.Blocked):
            m.ios_build_receipt(publications,receipts[2:],lambda _:True)
        with self.assertRaises(m.Blocked):
            m.ios_build_receipt(publications,[q+"v0.0.461/build-1561.1/"+a+" "+a],lambda _:True)
        with self.assertRaises(m.Blocked):
            m.ios_build_receipt(publications,receipts+[q+"v0.0.460/build-1561.1/"+a+" "+a],lambda _:True)
        with self.assertRaises(m.Blocked):
            m.ios_build_receipt(publications,[q+"v0.0.461/build-461/"+b+" "+b],lambda _:True)

    def test_apple_build_requires_exact_marketing_and_valid_unique_build(self):
        release=("1561.1","0.0.461")
        candidate={"id":"build-id","attributes":{"version":"1561.1","processingState":"VALID","expired":False}}
        wrong={"id":"other-build","attributes":{"version":"461","processingState":"VALID","expired":False}}
        with patch.object(m,"call",return_value={"data":{"type":"preReleaseVersions","attributes":{"version":"0.0.461","platform":"IOS"}}}) as get:
            self.assertIs(m.find_apple_build(None,[wrong,candidate],release),candidate)
            get.assert_called_once_with(None,"GET",m.APPLE+"/v1/builds/build-id/preReleaseVersion")
        with patch.object(m,"call",return_value={"data":{"type":"preReleaseVersions","attributes":{"version":"0.0.460","platform":"IOS"}}}):
            with self.assertRaises(m.Blocked):
                m.find_apple_build(None,[candidate],release)
        processing={"id":"build-id","attributes":{"version":"1561.1","processingState":"PROCESSING","expired":False}}
        self.assertIsNone(m.find_apple_build(None,[processing],release))
        self.assertIsNone(m.find_apple_build(None,[candidate,dict(candidate,id="duplicate")],release))
        with patch.object(m,"call") as get:
            self.assertIs(m.find_apple_build(None,[candidate],("1561.1",None)),candidate)
            get.assert_not_called()

    def test_ios_selector_preserves_explicit_mode_and_requires_exact_receipt_in_auto_mode(self):
        a="a"*40
        publications=["refs/tags/schoolday-published/ios/v0.0.461/"+a+" "+a]
        receipt=["refs/tags/schoolday-ios-build/v0.0.461/build-1561.1/"+a+" "+a]
        with patch.dict(m.os.environ,{"SCHOOLDAY_AUTO_DETECT_BUILD":"false","SCHOOLDAY_IOS_APPROVED_BUILD_NUMBER":"431"}):
            self.assertEqual(m.selected_ios_release(),("431",None))
        with patch.dict(m.os.environ,{"SCHOOLDAY_AUTO_DETECT_BUILD":"true","SCHOOLDAY_IOS_APPROVED_BUILD_NUMBER":"431"}), patch.object(m,"git_marker_rows",side_effect=[publications,receipt]), patch.object(m,"main_ancestor",return_value=True):
            self.assertEqual(m.selected_ios_release(),("1561.1","0.0.461"))
        with patch.dict(m.os.environ,{"SCHOOLDAY_AUTO_DETECT_BUILD":"true","SCHOOLDAY_IOS_APPROVED_BUILD_NUMBER":"431"}), patch.object(m,"git_marker_rows",side_effect=[publications,[]]), patch.object(m,"main_ancestor",return_value=True):
            with self.assertRaises(m.Blocked):m.selected_ios_release()

    def test_publication_workflow_uses_actual_archive_build_output_after_upload(self):
        workflow=(Path(__file__).parent.parent/".github/workflows/publish-ios.yml").read_text()
        upload=workflow.index("name: Upload to App Store Connect for TestFlight")
        record=workflow.index("name: Record successful ios publication")
        self.assertLess(upload,record)
        step=workflow[record:workflow.index("  store-listing:",record)]
        self.assertIn("BUILD_NUMBER: ${{ needs.build.outputs.build_number }}",step)
        self.assertIn("VERSION_NAME: ${{ needs.build.outputs.version }}",step)
        self.assertIn("run: bash scripts/record-ios-publication.sh",step)

    def test_identifier(self):
        with self.assertRaises(m.Blocked):
            m.identifier("../production")


if __name__ == "__main__":
    unittest.main()
