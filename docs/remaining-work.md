# Schoolday remaining development

Follow the repair-first master specification. Update with executed test/build evidence each cycle; this is not a claim of production readiness.

## Phase 1 — Stability
- [x] Diagnose main web CI failure at 170c06f: 24 mirrored messages vs 27 source messages.
- [x] Add idempotent cross-platform timeline backfill and upgrade regression test (CI verification pending).
- [ ] Verify main CI, Pages deployment and responsive screenshots; repair remaining failures.
- [ ] Test fresh and upgraded SQLite on actual web, iOS and Android clients; verify draft and data preservation.
- [ ] Audit duplicated schemas and migration drift; establish cross-platform regression tests.

## Phase 2 — Identity and authorization
- [ ] Normalize institutions, enrolment, roles, relationships, revocation and permission history.
- [ ] Enforce institution-scoped authorization independently of menus; validate adult consent, expiry and revocation.
- [ ] Complete education and age contexts and multi-role switching.

## Phase 3 — UI/UX consolidation
- [ ] Finish five-category navigation, profile and family redesign, shared actions and group settings.
- [ ] Validate mobile, tablet and desktop layout, split screen, accessibility and all specified viewport sizes.
- [ ] Finish chat interactions and honest feature status indicators.

## Phase 4 — Educational coverage
- [ ] Nursery, kindergarten, preschool and early childhood care.
- [ ] Primary, secondary, Form 6, foundation, matriculation, TVET, diploma, undergraduate, postgraduate and alumni modules.
- [ ] Shared credentials, calendar, attendance, authorized pickup and research workflows.
- [ ] Fictional sample accounts for all required roles and levels.

## Phase 5 — Communication and collaboration
- [ ] Verified identity, encrypted storage, authenticated envelopes, replay protection and key revocation.
- [ ] BLE/Wi-Fi/Internet adapters and external LoRa bridge; store-and-forward and conflict recovery.
- [ ] Meetings using suitable transports and consent; group governance and election protocol under partitions.

## Phase 6 — Device controls and wallet
- [ ] OS-supported parental controls and Quiz Unlock; distinguish simulation from enforcement.
- [ ] Review formal FFMSP proposal, threat model and tests; no unsupported double-spend guarantees.
- [ ] Compliant real purchases after security and store policy validation; keep demo points separate.

## Phase 7 — Production readiness
- [ ] Security, child protection, privacy, consent, account recovery, export/deletion and regulatory review.
- [ ] Localization (MS, EN, ZH, TA), accessibility and release testing.
- [ ] App store entitlements, signing, deployment and hardware compliance.
