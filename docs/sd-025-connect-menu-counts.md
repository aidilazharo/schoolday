# SD-025: Connect menu notification counts
The Connect submenu follows the approved one-row layout: leading icon and title, gray trailing subtitle, and a reserved compact badge slot. Subtitles align at the trailing side in other submenus as well. Zero and unavailable counts are hidden; counts above 99 display 99+. At large text sizes the row can wrap instead of clipping accessible text.

When Connect is open in the foreground and the current authenticated session is valid, the clients request only the aggregate counts from GET /v1/auth/notifications/menu-counts. It requires the exact expected-account header and rechecks the session before returning. Results are never stored on disk; stale, rejected, expired, foreign-account and closed menu responses are not displayed. Every reopen refreshes, and a visible menu refreshes at 30-second intervals.

- Chats: unread private/group notification records in the existing 30-day inbox (test notifications excluded, not truncated to 100 rows).
- Games: active, ready Tic-tac-toe games awaiting the current player's move in the existing visible game list.
- Meetings: unexpired incoming pending invitations in the existing adult-only, accepted-contact meeting list.
- Contacts: incoming pending requests in the existing list, only where the same verified friend eligibility still applies.
No new notification delivery, migration, database privilege, or payment changes. Reading these badges does not mark notifications read. The counts are not a claim of full per-chat unread message reconciliation or native push delivery.
