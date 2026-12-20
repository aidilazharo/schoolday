# Verified institution access and guardian decisions (SD-003/SD-004)

This candidate adds a separate, restricted institution access surface. Existing primary institution, adult family sharing, community administration and room membership are not evidence of enrollment or guardianship. Do not derive a minor's permission from any of them.

## Operator provisioning

After separately verifying the school relationship and age band under the institution's approved process, a trusted provisioning operator records the user, institution, role and coarse age band in `institution_enrollments`. Record only the verification time and age band; keep identity papers and dates of birth out of these tables. Use separate enrollment records for multiple roles. The API role cannot create or update enrollment or guardianship records. Do not use the API runtime account for operator actions.

Record a guardianship only after verifying an adult parent's authority for the learner at the same institution. Link the two current verified enrollment rows and set an expiry. A parent link is not itself a grant. End access immediately by setting `revoked_at` on the enrollment or guardianship. Do not clear that date, extend a lapsed link, repoint the IDs, or reuse a revoked enrollment or expired link; create newly verified records with new IDs. Preserve access logs only for the approved retention period.

## Authenticated API contract

- `GET /v1/auth/institution-access/enrollments`: caller's active enrollments only. No learner roster or age-band data.
- `GET /v1/auth/institution-access/guardianships`: caller's verified relationships with minors, opaque guardianship ID, institution ID, policy version and current grant state. No child identity details.
- `POST /v1/auth/institution-access/consent`: body `{guardianshipId, scope:"class-activities", policyVersion:1, decision:"grant"|"revoke"}`. Only the authenticated, verified adult guardian of that relationship can change their own decision. It is append-only and private. Show the current scope/terms and require an explicit decision in the client before sending.
- `GET /v1/auth/institution-access/class-activities/:institutionId/rooms`: returns the caller's explicitly assigned restricted class/course rooms with a matching verified role. Verified adult students and teachers qualify; minors need a current grant from an eligible guardian (max 365 days, also bounded by the guardianship's expiry). Unknown age fails closed. Parents get no student-room access from a link. Each guardian may withdraw their own grant; another eligible guardian's current grant is independent. Operators can end a disputed relationship or enrollment.

Checks use server time and re-read current facts for every guarded request. Authorization and room filtering share one PostgreSQL snapshot, so the ID of a different institution cannot broaden access. The backend never asks a client to report its age or assert a guardian role to make these decisions.

## Rollout limits

An institution operator's verification procedure, a client consent screen with reviewed terms, acceptance on all three clients, and a migration review remain outstanding. The candidate does not switch existing chat, course content, calls, files, learning modules or public community groups to this contract. Before using an existing feature for restricted class activity, apply the same live authorization at every read, mutation, sync and media access. The new endpoint's result is neither a durable entitlement nor a replacement for a resource-level check. Do not promote either task to accepted just from adding these routes.

## Standalone client preview

Run `node scripts/check-guardian-consent-preview.mjs` from `apps/app`
with Playwright Chromium for the local preview. It uses only fictional
relationships and mock acknowledgements. It checks that the current scope is
shown, each change requires an explicit choice, and the displayed grant
changes only after a matching confirmation. The preview deliberately does
not collect learner details, contact an institution, or use a Schoolday
session. It is not wired into the app and does not approve production terms
or substitute for real guardian, operator and device acceptance.
