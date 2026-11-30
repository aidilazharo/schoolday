# Schoolday remaining development

Follow the repair-first master specification. Update with executed test/build evidence each cycle; this is not a claim of production readiness.

## Phase 1 — Stability
- [x] Diagnose main web CI failure at 170c06f: 24 mirrored messages vs 27 source messages.
- [x] Add idempotent cross-platform timeline backfill and upgrade regression test (CI verification pending).
- [x] Previous repair cbf9db2: web tests, Pages and native build workflows passed.
- [ ] Verify v14 CI and expanded viewport checks.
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

## Cycle 2 implementation (verification pending)
- v14 local adult consent event history, request/approve/reject/revoke/expiry; scope limited to institution memberships. This is a fictional local demonstration, not verified identity or production authorization.
- Minor-only family balance query, adult-transfer guard, restricted minor contacts, duplicate active unlock guard.
- QR identity hidden until requested; expanded responsive test sizes.
- Remaining phases are not complete. Real P2P, FFMSP, OS device enforcement and production security remain blocked by required implementations, hardware/entitlements and verification.

## Cycle 3
- [x] v14 web and Pages workflow and native build checks passed.
- [ ] Verify v15 local calendar, role-scoped access, event creation and RSVP across clients (CI pending).
- [ ] Complete recurring events, reminders, synchronized calendars and authorized draft publication.

## Cycle 4
- [x] v15 local calendar CI and Pages deployment passed on web and native.
- [ ] Verify unified family member dashboard and browser flow on all platforms (CI pending).

## Visual refresh
- [ ] Verify v0.0.2 redesigned web screens, search, profile disclosure, and native build checks.
- [ ] Validate visual parity on physical phones and tablets; native rendering has not been manually inspected.

## Local community economics and moderation
- [x] Local institution support channels, one-point paid likes and support question escrow, one accepted answer, five-member local voting and escalating group-only posting restriction.
- [ ] Verify multi-device identities, trusted clock, atomic distributed settlement, institutional appeals and safeguarding; never apply local demo sanctions to real children.

## Voice and video call development
- [x] Implement web-only adult demo call UI, manual SDP exchange and bounded two-party WebSocket signalling service; CI and physical-device testing pending.
- [ ] Deploy a secured development signalling endpoint; validate real audio/video on two browsers and offline Wi-Fi.
- [ ] Verified identity, safeguarding, TURN credentials, automatic LAN discovery, native Swift/Kotlin integration, push incoming calls, SFU classrooms and cross-platform tests.

## Games
- [x] Games under Connect, local chess/Tic-Tac-Toe, WebGL block world and private server-authoritative multiplayer lab; CI pending.
- [ ] Native WebView integration, verified contacts and guardian permissions, real device LAN and internet tests, WebRTC DataChannel/LoRa adapters, tournaments, rankings and persistence. No public matchmaking or point wagering.

## Game engine decision gate
- [x] Audit current architecture and implement browser benchmark / offline asset manifest; CI and device testing pending.
- [ ] Measure matched physical-device Godot / browser workloads; native embedding, Babylon Native compatibility, memory, heat and 15–30 minute battery trials remain unverified.
