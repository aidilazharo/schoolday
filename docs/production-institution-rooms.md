# Production institution chat workspace

The signed-in home uses the existing monochrome demo chat pattern on Web, Android and iOS: institution grouping, approved institution logos, search, workspace selection, room headers, message bubbles, desktop/tablet split panes and compact single-pane navigation. No sample membership or fictional message is seeded into production.

## Release gate

Keep SCHOOLDAY_INSTITUTION_ROOMS_ENABLED unset or false until the following steps are completed:

1. Back up the production PostgreSQL database. Apply migration 003-institution-rooms.sql with the database migration administrator (existing migration runner verifies checksums and uses the migration lock). Do not give the API user schema creation or ownership privileges.
2. In the same schoolday database, grant the actual runtime role only:
```sql
GRANT SELECT ON public.institutions, public.institution_rooms, public.institution_room_members TO schoolday_runtime;
GRANT SELECT, INSERT ON public.institution_room_messages TO schoolday_runtime;
GRANT USAGE ON SEQUENCE public.institution_room_messages_seq_seq TO schoolday_runtime;
```
3. Provision only independently verified institutions and adult account memberships. An account registration alone does not grant any institution access. Institution IDs and room IDs must be URL-safe ASCII letters, digits, underscores or hyphens, 1–100 characters. The optional logo_key is a vetted bundled logo identifier (sk, smk or um); set NULL for any institution without a matching verified logo. Never assign a logo to an unrelated institution.
4. For each room, set role and can_post individually. For an announcement room, allow posting only for authorized staff. Revocation is an administrator operation: set institution_room_members.active=false. A trusted moderator can hide a message by setting institution_room_messages.hidden=true. Do not expose these administrator credentials to the API runtime.
5. Complete privacy review, retention/deletion policy, moderation and reporting arrangements, and controlled adult-account acceptance tests. Group posts are server-readable, transported via HTTPS; they are not end-to-end encrypted. Private paired messaging remains separate and retains its existing encrypted transport. Institution rooms currently require internet; LAN delivery is not implemented for groups.
6. Set SCHOOLDAY_INSTITUTION_ROOMS_ENABLED=true on the API only and deploy. Check /health for institutionRooms:true. Deploy the web app and updated native builds. Leave the feature disabled if readiness or membership authorization fails.

## Administrator provisioning

Use parameterized SQL in an approved administrator workflow. Insert the institution, then its rooms, then link registered user IDs to explicit room memberships. No automatic joining by email domain or user-selected school name. A user may have different roles in different rooms and institutions. There is no institution admin onboarding UI yet.

## Acceptance

- Two accounts with different institutions cannot read or post in each other's rooms.
- One account with two approved institutions can switch between them.
- A read-only parent account cannot post; a member with can_post may post.
- Duplicate message ID with the same payload remains one message; conflicting content is rejected.
- Revoked membership removes the room and denies subsequent access.
- Hidden messages are omitted from history.
- Verify actual Android, iOS and browser layouts with test accounts; check tablet split-pane and phone back navigation.
- Confirm there are no sample accounts, institution memberships, or sample messages in the live database.

This increment is the production institution-chat core, not full demo feature parity. Institution administration UI, verified school onboarding, guardian/minor accounts, polls, reactions, group election, reporting UI, notifications, offline group delivery, attachments, learning modules and wallets remain separate acceptance items. The room gate defaults off to avoid disrupting the existing production API or publishing incomplete safety features.
