# Private Spaces foundation (controlled testing only)

Use the existing private schoolday-private bucket in sgp1. Disable public listing and CDN. Use a limited bucket-only Read/Write/Delete key. Never expose credentials to a browser, mobile app, build logs or GitHub. No new bucket is created by the code.

API runtime configuration:
- SCHOOLDAY_STORAGE_ENABLED=false (set true after migration, grants and smoke test).
- SCHOOLDAY_STORAGE_UPLOADS_ENABLED=false (keep false until reviewed controlled testing).
- SPACES_REGION=sgp1
- SPACES_ENDPOINT=https://sgp1.digitaloceanspaces.com
- SPACES_BUCKET=schoolday-private
- SPACES_ACCESS_KEY_ID and SPACES_SECRET_ACCESS_KEY: encrypted runtime secrets.

1. Back up the database. Use the authorized migration administrator with the correct DATABASE_URL and CA to run the existing approved migration command:
       SCHOOLDAY_ALLOW_DATABASE_MIGRATION=yes npm run migrate
   Migration 004 is additive. Keep the runtime role separate.
2. As migration administrator grant only the actual runtime role (replace if different):
       GRANT SELECT, INSERT, DELETE ON public.storage_files TO schoolday_runtime;
       GRANT UPDATE (state,updated) ON public.storage_files TO schoolday_runtime;
   Do NOT grant UPDATE on scan_status to the runtime role. A separately authorized scanning service will be needed. Do not manually mark unscanned uploads clean.
3. In the API runtime console run:
       SCHOOLDAY_ALLOW_STORAGE_SMOKE=yes npm run storage:smoke
   This creates a random synthetic private object, checks it and deletes it. The script never prints keys. If cleanup fails check schoolday/smoke/.
4. Set SCHOOLDAY_STORAGE_ENABLED=true and redeploy. Check /v1/storage/status. A failed migration, permissions check, or Spaces probe disables storage, not the rest of the API. Run npm run check:runtime to detect required storage prerequisites.
5. Keep user uploads disabled until a reviewed scanner/reconciliation process and physical client acceptance are implemented. No live user files should be accepted during initial setup.

## API contract
All file actions use existing verified session auth (native Bearer or browser HttpOnly cookie with permitted origin and X-Schoolday-Client: web). GET /v1/storage/status is public coarse readiness. File endpoints never accept owner IDs or object keys from users.
- POST /v1/storage/upload: raw body, Content-Length, Content-Type (image/png, image/jpeg, application/pdf), X-Schoolday-Filename (safe ASCII name matching extension). Returns 201 and quarantined metadata. Max 10 MiB; 100 MiB/100 reserved files per user; fixed rate limits and two concurrent uploads per API process.
- GET /v1/storage/files: owner-only metadata.
- GET /v1/storage/files/:id: owner-only metadata.
- GET /v1/storage/files/:id/download: 60-second attachment-only signed GET, only if a trusted scanner has marked the exact immutable object clean. No user-facing scanner/approval endpoint exists.
- DELETE /v1/storage/files/:id: owner-only; deletes the object before metadata; retry on uncertain deletion.

Uploads go through API (not presigned PUT), so request length and quota are enforced before writing. Objects use random server-generated keys under schoolday/quarantine/. Headers/magic bytes are preliminary validation, not a malware scan. Data is not publicly accessible and direct private chat end-to-end encryption is not provided by this generic storage layer. Pending/failed reservations count toward quota; crash reconciliation, retention and scanner worker remain required. Do not configure lifecycle expiry that removes valid objects without metadata reconciliation. Signed URLs are bearer credentials until expiry: do not log them. Cross-user sharing, institution ACLs, profile/logo/quiz/learning integration, Web/Android/iOS attachment UI, voice/video uploads and production moderation remain pending. Do not enable general public uploads or claim feature acceptance yet.

## Chat attachment selection (SD-019, SD-054)
Group composers support contextual system photo selection and camera preview; Web and Android offer selected video/PDF metadata and iOS offers PDF/video file metadata. These are local preview/selection flows only. No chat upload, message reference, recipient download, or scanning bypass is enabled. Selected files are limited to 10 MB where byte size is available. Android camera uses system thumbnail capture and browser camera capture depends on the device. Full-resolution capture, video capture, safe metadata removal, authenticated attachment sharing, trusted scanning, encryption/local persistence, and actual device tests remain tracked. Do not confuse private quarantined uploads with delivered chat attachments.

## Controlled group photo reference pilot
Migration 015 adds private scanned-file references. The iOS composer can submit a JPEG and retry publication using its uploaded file ID. Group photo routes require an active membership; testing additionally requires explicit `SCHOOLDAY_GROUP_PHOTO_TEST_ENABLED=yes`, `SCHOOLDAY_GROUP_PHOTO_TEST_ROOMS` and `SCHOOLDAY_GROUP_PHOTO_TEST_EMAILS` allowlists, private storage and upload configuration. Keep all disabled until a separately authorized trusted scanner is implemented and verified, and use isolated consenting adult test rooms only. Do not manually mark files clean. Photos are not published while pending/rejected. No points charged in controlled test; production media rates/atomic debit, scanner service, web/Android client wiring, device validation and cleanup remain pending. Use the normal approved migration procedure for 015; no automatic approval or live deployment here.
