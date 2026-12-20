# Store listing synchronization
The hourly Android and iOS release workflows synchronize approved English and Malay marketing text, Google Play title/icon, and any reviewed native screenshots in store-listing/screenshots. Set Actions variable SCHOOLDAY_STORE_LISTINGS_ENABLED=true to authorize store writes. Credentials stay in Actions secrets. Do not run manual Google edits concurrently. The workflow submits Google Play listing changes for review by default. Set SCHOOLDAY_GOOGLE_LISTING_SEND_FOR_REVIEW=false to request a manual-review hold. Apple updates promotional text on live versions and description/screenshots on editable draft versions only. Production releases remain subject to the configured release workflow and store review.

Google Play may reject `changesNotSentForReview=true` when the app requires automatic review. The workflow reports that condition without silently changing an explicit manual hold. To resume automatic submission, set `SCHOOLDAY_GOOGLE_LISTING_SEND_FOR_REVIEW=true` or leave it unset. A commit that submits for review can include other changes already pending in Play Console. When automatic submission is enabled but Play requires manual review, the workflow retries the edit as held for review and reports that Console submission remains outstanding. An existing review is never cancelled by this workflow.


## Capture real native app screenshots
Use fictional test accounts and inspect every image for personal data, credentials, notifications, misleading content or unreleased features. Do not upload web screenshots as native app screenshots. Use actual native builds on an Android emulator/device and iPhone/iPad simulators. Capture each screen after navigating to it. Install Python dependencies with `python3 -m pip install -r scripts/logo-requirements.txt`.

Recommended sequence: 01-community-chats (joined fictional campus), 02-private-messages (fictional conversation), 03-quick-quiz, 04-campus-directory, 05-email-sign-in. Use only screens accessible in the current build. The first image should showcase the core value, not login.

Android example: configure portrait 1080x1920 emulator, open the app, then:
`python3 scripts/capture-store-screenshot.py android en-US phoneScreenshots 01-community-chats --confirm-fictional-data`

iPhone example: boot an iPhone 16/17 Pro Max simulator, install and open the app, then:
`python3 scripts/capture-store-screenshot.py ios en-US APP_IPHONE_67 01-community-chats --confirm-fictional-data`

iPad example: boot a 13-inch iPad Pro simulator:
`python3 scripts/capture-store-screenshot.py ios en-US APP_IPAD_PRO_3GEN_129 01-community-chats --confirm-fictional-data`

Repeat for all screens, with ordered filenames. Use locale-specific captures for Malay where available. The scripts validate PNG format, dimensions and count; the operator must review visual accuracy. Commit reviewed screenshots to main. No empty or fabricated assets will be uploaded.

Google replaces only supplied screenshot categories in a transactional edit; missing categories are preserved. Apple uploads missing screenshots in editable sets. Existing different Apple screenshots are preserved and reported as a conflict; inspect and replace them in App Store Connect before rerunning. Apple screenshot processing and review are separate from API upload. Use the console to verify order and visible product page. The scripts never change pricing, privacy declarations or release tracks.

Run `python3 scripts/test-store-listings.py` and `python3 scripts/update-store-listings.py validate` before committing. Trigger `bash scripts/server-runner.sh store-listings` or dispatch the native workflows. Confirm store-listing job success and console review status.

## Automatic iOS screenshot candidates
The iOS store screenshot capture workflow runs native XCUITest on clean iPhone medium, iPhone large and 13-inch iPad simulators. It exports the real sign-in and registration screens as PNG artifacts for English (UK). iPhones must be portrait and iPads landscape; no image resizing, placeholder artwork, real student accounts, or automated login is used. Download the three artifacts from the workflow, review every screenshot, then copy their ios/ trees into store-listing/screenshots/ and commit approved assets. Add further genuine in-app captures using an isolated fictional test account before submission; sign-in screenshots alone are not a full product-page showcase. The publishing job checks Apple asset processing and checksum/counts for supplied sets and reports missing/empty English (UK) phone medium, phone large and iPad media as a blocker. Existing unrelated approved media is preserved. Do not upload unreviewed artifacts or submit for review automatically.
