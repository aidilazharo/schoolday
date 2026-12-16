import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("listing", Path(__file__).with_name("update-store-listings.py"))
listing = importlib.util.module_from_spec(spec)
spec.loader.exec_module(listing)


class ListingTests(unittest.TestCase):
    def test_manifest(self):
        self.assertEqual(listing.load_manifest()["appleAppId"], "6842745633")

    def test_google_no_change_discards_edit(self):
        m = listing.load_manifest()
        item = m["content"]["en"]
        with patch.object(listing, "request", side_effect=[
            {"id": "edit"}, {"listings": [{"language": "en-US", "title": item["title"], "shortDescription": item["short"], "fullDescription": item["description"]}]}, {}
        ]) as req:
            listing.google_sync(None, m)
            self.assertEqual([c.args[1] for c in req.call_args_list], ["POST", "GET", "DELETE"])

    def test_google_changes_validate_then_commit(self):
        with patch.object(listing, "request", side_effect=[{"id": "edit"}, {"listings": [{"language": "en-US"}]}, {}, {}, {}]) as req:
            listing.google_sync(None, listing.load_manifest())
            self.assertEqual([c.args[1] for c in req.call_args_list], ["POST", "GET", "PATCH", "POST", "POST"])
            self.assertEqual(set(req.call_args_list[2].kwargs["json"]), {"title", "shortDescription", "fullDescription"})
            self.assertTrue(req.call_args_list[-1].args[2].endswith(":commit"))
            self.assertEqual(req.call_args_list[-1].kwargs["params"], {"changesNotSentForReview": "true", "changesInReviewBehavior": "ERROR_IF_IN_REVIEW"})

    def test_google_error_reports_safe_operation_and_review_conflict(self):
        from unittest.mock import Mock
        session = Mock()
        session.request.return_value.status_code = 400
        session.request.return_value.json.return_value = {"error": {"status": "FAILED_PRECONDITION", "message": "private raw detail", "details": [{"reason": "CHANGES_ALREADY_IN_REVIEW"}]}}
        with self.assertRaises(listing.StoreError) as ctx:
            listing.request(session, "POST", listing.PLAY + "package/edits/private-id:commit")
        self.assertIn("edits.commit HTTP 400", str(ctx.exception))
        self.assertIn("changes already in review", str(ctx.exception))
        self.assertNotIn("private", str(ctx.exception))

    def test_google_cleanup_does_not_mask_original_error(self):
        with patch.object(listing, "request", side_effect=[{"id": "edit"}, {"listings": [{"language": "en-US"}]}, listing.StoreError("original failure"), listing.StoreError("cleanup failed")]):
            with self.assertRaisesRegex(listing.StoreError, "original failure"):
                listing.google_sync(None, listing.load_manifest())

    def test_google_failure_discards(self):
        with patch.object(listing, "request", side_effect=[{"id": "edit"}, {"listings": [{"language": "en-US"}]}, listing.StoreError("failed"), {}]) as req:
            with self.assertRaises(listing.StoreError):
                listing.google_sync(None, listing.load_manifest())
            self.assertEqual(req.call_args_list[-1].args[1], "DELETE")

    def test_google_icon_upload_and_commit(self):
        icon = b"\x89PNG\r\n\x1a\nsynthetic"
        m = listing.load_manifest()
        item = m["content"]["en"]
        rows = {"listings": [{"language": "en-US", "title": item["title"], "shortDescription": item["short"], "fullDescription": item["description"]}]}
        with patch.object(listing, "request", side_effect=[{"id": "edit"}, rows, {"images": [{"sha256": "old"}]}, {}, {}, {}, {}]) as req:
            listing.google_sync(None, m, icon)
            self.assertEqual([c.args[1] for c in req.call_args_list], ["POST", "GET", "GET", "DELETE", "POST", "POST", "POST"])
            self.assertIn("/upload/androidpublisher/", req.call_args_list[4].args[2])
            self.assertEqual(req.call_args_list[4].kwargs["data"], icon)

    def test_google_bootstraps_primary_listing(self):
        with patch.object(listing, "request", side_effect=[{"id": "edit"}, {"listings": []}, {}, {}, {}]) as req:
            listing.google_sync(None, listing.load_manifest())
            self.assertEqual([c.args[1] for c in req.call_args_list], ["POST", "GET", "PUT", "POST", "POST"])
            self.assertEqual(req.call_args_list[2].kwargs["json"]["title"], "Schoolday")

    def test_google_icon_unchanged(self):
        icon = b"\x89PNG\r\n\x1a\nsynthetic"
        m = listing.load_manifest()
        item = m["content"]["en"]
        rows = {"listings": [{"language": "en-US", "title": item["title"], "shortDescription": item["short"], "fullDescription": item["description"]}]}
        with patch.object(listing, "request", side_effect=[{"id": "edit"}, rows, {"images": [{"sha256": listing.hashlib.sha256(icon).hexdigest()}]}, {}]) as req:
            listing.google_sync(None, m, icon)
            self.assertEqual([c.args[1] for c in req.call_args_list], ["POST", "GET", "GET", "DELETE"])

    def test_google_screenshot_replacement(self):
        m = listing.load_manifest()
        item = m["content"]["en"]
        rows = {"listings": [{"language": "en-US", "title": item["title"], "shortDescription": item["short"], "fullDescription": item["description"]}]}
        media = {"en-US": {"phoneScreenshots": [("01-chat.png", b"one"), ("02-quiz.png", b"two")]}}
        with patch.object(listing, "request", side_effect=[{"id":"edit"}, rows, {"images":[{"sha256":"old"}]}, {}, {}, {}, {}, {}]) as req:
            listing.google_sync(None, m, screenshots=media)
            self.assertEqual([c.args[1] for c in req.call_args_list], ["POST","GET","GET","DELETE","POST","POST","POST","POST"])

    def test_apple_existing_screenshots_preserved(self):
        media = {"APP_IPHONE_67":[("01-chat.png",b"fictional")]}
        sets = [{"id":"set","attributes":{"screenshotDisplayType":"APP_IPHONE_67"}}]
        rows = [{"id":"existing","attributes":{"fileName":"other.png","sourceFileChecksum":"other"}}]
        with patch.object(listing, "apple_pages", side_effect=[sets, rows]), patch.object(listing,"request") as req:
            with self.assertRaises(listing.StoreError):
                listing.apple_sync_media(None,"locale",media)
            req.assert_not_called()

    def test_apple_schoolday_display_dimensions(self):
        self.assertIn((1206, 2622), listing.assets.APPLE_SIZES["APP_IPHONE_61"])
        self.assertIn((1179, 2556), listing.assets.APPLE_SIZES["APP_IPHONE_61"])
        self.assertIn((2752, 2064), listing.assets.APPLE_SIZES["APP_IPAD_PRO_3GEN_129"])

    def test_apple_required_media_missing_is_not_success(self):
        with patch.object(listing, "apple_pages", return_value=[]):
            with self.assertRaisesRegex(listing.StoreError, "Missing required"):
                listing.verify_apple_required_media(None, "locale")

    def test_apple_processing_pending_then_complete(self):
        def row(state):
            return {"attributes": {"fileName": "01-welcome.png", "sourceFileChecksum": "hash",
                                   "assetDeliveryState": {"state": state}}}
        with patch.object(listing, "apple_pages", side_effect=[[row("PROCESSING")], [row("COMPLETE")]]):
            self.assertEqual(listing.verify_apple_set(None, "set", {"01-welcome.png": "hash"}, attempts=2, interval=0), 1)

    def test_apple_processing_failure_and_checksum_mismatch(self):
        for state, error in [("FAILED", "processing failed"), ("COMPLETE", "checksum")]:
            row = {"attributes": {"fileName": "01-welcome.png", "sourceFileChecksum": "wrong",
                                  "assetDeliveryState": {"state": state}}}
            with patch.object(listing, "apple_pages", return_value=[row]):
                with self.assertRaisesRegex(listing.StoreError, error):
                    listing.verify_apple_set(None, "set", {"01-welcome.png": "hash"}, attempts=1)

    def test_apple_empty_set_is_not_success(self):
        with patch.object(listing, "apple_pages", return_value=[]):
            with self.assertRaisesRegex(listing.StoreError, "absent"):
                listing.verify_apple_set(None, "set", attempts=1)

    def test_public_listing_urls_require_both_actual_pages(self):
        from unittest.mock import Mock
        m = listing.load_manifest()
        good = [Mock(status_code=200, text='<meta name="schoolday-page" content="support">'),
                Mock(status_code=200, text='<meta name="schoolday-page" content="marketing">')]
        with patch.object(listing, "print", create=True):
            get = Mock(side_effect=good)
            self.assertTrue(listing.public_listing_urls_ready(m, get))
            self.assertEqual(get.call_count, 2)
            self.assertFalse(listing.public_listing_urls_ready(m, Mock(return_value=Mock(status_code=200, text="Home"))))
            self.assertFalse(listing.public_listing_urls_ready(m, Mock(side_effect=OSError("offline"))))

    def test_apple_draft_urls_when_pages_verified(self):
        m = listing.load_manifest()
        item = m["content"]["en"]
        versions = [{"id":"draft","attributes":{"platform":"IOS","appVersionState":"PREPARE_FOR_SUBMISSION"}}]
        locales = [{"id":"loc","attributes":{"locale":"en-US","description":item["description"],"promotionalText":item["promo"]}}]
        actual = {**locales[0]["attributes"],"supportUrl":m["supportUrl"],"marketingUrl":m["marketingUrl"]}
        with patch.object(listing,"apple_pages",side_effect=[versions,locales]), patch.object(listing,"request",side_effect=[
            {"data":{"attributes":{"bundleId":m["appleBundleId"]}}},{},{"data":{"attributes":actual}}]) as req:
            listing.apple_sync(None,m,publish_urls=True)
            self.assertEqual(req.call_args_list[1].kwargs["json"]["data"]["attributes"],{"supportUrl":m["supportUrl"],"marketingUrl":m["marketingUrl"]})

    def test_apple_live_only_promotion(self):
        m = listing.load_manifest()
        promo = m["content"]["en"]["promo"]
        versions = [{"id": "live", "attributes": {"platform": "IOS", "appVersionState": "READY_FOR_DISTRIBUTION"}}, {"id": "review", "attributes": {"platform": "IOS", "appVersionState": "IN_REVIEW"}}]
        localizations = [{"id": "loc", "attributes": {"locale": "en-US", "description": "Existing"}}]
        with patch.object(listing, "apple_pages", side_effect=[versions, localizations]), patch.object(listing, "request", side_effect=[
            {"data": {"attributes": {"bundleId": m["appleBundleId"]}}}, {}, {"data": {"attributes": {"promotionalText": promo}}}
        ]) as req:
            listing.apple_sync(None, m)
            self.assertEqual(req.call_args_list[1].kwargs["json"]["data"]["attributes"], {"promotionalText": promo})


if __name__ == "__main__":
    unittest.main()
