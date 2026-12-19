# SD-068: alias-only ranking fixture

This standalone experiment projects up to four fixed fictional rows to
`{alias, rank, points}`. It does not expose identity, institution ID, or profile
fields. For comparison, it uses competition ranking (1, 1, 3) for equal points
and a fixed alias order within ties. It leaves the live ranking rules unchanged.

For an institution view, an injected fixture membership must match the selected
institution before loading any rows. Membership must still be active for that
institution at the same revision before any ranks are returned. Invalid or
cross-institution results are rejected as a whole. A denied institution view
does not fall back to overall. The explicit overall view contains only the
same allowed fictional rows.

Run `node --test tests/alias-cohort-ranking.test.mjs` from `apps/api`.
No API endpoint, database, live account, actual institution role, real consent,
profile card, or native client is tested or wired to this fixture.
