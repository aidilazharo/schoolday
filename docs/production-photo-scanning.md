# Production photo validation

Schoolday now defaults to server-side image sanitization for new JPEG/PNG uploads. Set `SCHOOLDAY_STORAGE_SCAN_MODE=image-validation` explicitly on the API to select this mode. Sharp is installed as a runtime dependency; no separate scanner service is required for these images. The API must successfully self-test JPEG and PNG encoding at startup before storage is available in this mode.

Required API settings:

- SCHOOLDAY_STORAGE_ENABLED=true
- SCHOOLDAY_STORAGE_UPLOADS_ENABLED=true
- SCHOOLDAY_GROUP_PHOTOS_ENABLED=true
- SCHOOLDAY_STORAGE_SCAN_MODE=image-validation
- Existing private Spaces credentials and applied migrations 004/015.

The API bounds input to 10 MiB and 20 megapixels, checks type and extension, decodes and re-encodes JPEG/PNG, auto-orients, limits output dimensions to 2048 pixels, strips metadata, rejects invalid or multi-page images, and stores only the new image bytes. Size, digest and quota refer to the sanitized object. The server records clean for the newly generated object, not the original upload. Delivery still requires confirmed private storage, ownership, group membership and a clean status. Image sanitization reduces risk but is not antivirus scanning or moderation.

GET /v1/storage/status reports scanMode, imageValidationReady, scanPipelineReady (image readiness only), and documentScanPipelineReady (false until separately monitored). Old pending photo uploads are not silently approved; remove the attachment and re-upload it after the update. PDFs remain pending for a separately trusted antivirus scanner.

## Optional ClamAV mode and document scanning

Set SCHOOLDAY_STORAGE_SCAN_MODE=clamav to restore mandatory external scanning for all uploads. Run a dedicated worker with ClamAV and current signatures (freshclam). Use a distinct database login named schoolday_scanner, with verified TLS and only USAGE on public, SELECT on the storage_files columns read by the worker and UPDATE(scan_status) on storage_files. Set SCHOOLDAY_SCANNER_DATABASE_URL and SCHOOLDAY_SCANNER_DATABASE_CA_CERT plus private Spaces credentials in the worker only. Run npm run storage:scan in apps/api on a recurring supervised schedule. Do not use migration administrator credentials. Worker errors leave files quarantined. The public API still does not have UPDATE(scan_status) privileges. Verify clean, infected, oversized, malformed and unavailable cases before operating the scanner.

iOS already polls for clean status and can send newly sanitized photos without waiting for ClamAV. Other clients need their own photo sending integration where not already implemented. Images are private in Spaces but not end-to-end encrypted. No content-moderation or antivirus guarantee is implied by image validation.
