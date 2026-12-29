# SD-102 Android foreground upload progress

The profile photo and room attachment upload now write the existing fixed-length HTTPS body in bounded 64 KiB chunks. Progress advances only after a successful output-stream write. A complete byte count means the request body has been written, not that the server has accepted, scanned or delivered it.

The visible indicator is scoped to the current foreground upload. The last chunk displays “Waiting for server confirmation…”; server errors do not become delivery success. Existing upload size/file-type limits, authentication, security scanning, authorization and attachment retry identity are unchanged. A known successful upload is retained for subsequent scan/delivery retry rather than uploading again. Account and room retirement prevent stale progress or follow-up attachment actions.

iOS profile and room-media uploads use the existing ephemeral authenticated URLSession with a per-task delegate that also refuses redirects. Monotonic bounded sent-byte callbacks drive the in-app indicator; after the body is sent the UI waits for server confirmation. Existing ActivityKit room-media progress displays only generic percentages or phase text, never identifiers or raw byte counts. Late or retired callbacks cannot create a new activity. Existing scan, outbox and delivery handling is retained; neither a sent body nor the completion indicator is a delivery receipt.

This is a partial implementation. It does not add OS background upload, durable cross-process reconciliation, ActivityKit push tokens, or authorized remote game/event subscriptions. Those and hosted native SDK validation remain separate.
