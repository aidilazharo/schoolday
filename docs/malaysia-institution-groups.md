# Malaysia institution group catalogue

Bundled snapshot: 10230 unique KPM school codes from June 2022 (all 16 states/territories), 20 JPT public universities, 70 private university-level institutions and 36 university colleges reviewed against the MQA register on 2026-12-09. The MQA register includes historical qualifications and campuses; obvious campus duplicates are consolidated into parent institutions. These are not verified current operating-status records. New schools, private/international schools and kindergartens require an updated authorized KPM snapshot. No personal contact details are imported.

Sources: https://github.com/apitlekays/MySchoolList/tree/967adfcd992af8c2660d2009514de00f3929e346 (KPM June 2022 data mirror); https://jpt.mohe.gov.my/portal/index.php/ms/ipt/ipt-awam/universiti-awam; https://www.mqa.gov.my/mqr/english/eakrbyipts.cfm; https://www2.mqa.gov.my/mqr/english/eakrbyiptsku.cfm.

The catalog is bundled inside API src, so Docker and App Platform deployments include it. Optional SCHOOLDAY_INSTITUTION_DIRECTORY_PATH overrides it using the existing snapshot format. Imported snapshots require stable string IDs and a real calendar date in YYYY-MM-DD form for `asOf`; malformed imports are rejected rather than served to clients. The existing eight group IDs are preserved, and other school IDs are derived from KPM school codes. Join requests materialize the actual chat group and membership transactionally; no fake members or admins are seeded. Community displays only joined groups, and Join group requires search. Search by institution name, common SK/SMK abbreviation, state, or school code. Apply migration 005 and enable institution rooms before deployment.

## December 2026 naming and MRSM update

The API abbreviates the six requested school prefixes and removes UIA/UIAM from the public name while keeping institution IDs and original searchable aliases. The separate MARA catalogue adds 58 source-listed secondary schools (including Dungun, reported as the 58th MRSM by MARA in January 2026) to the 10,230 KPM schools. It contains only institutional names, state and stable Schoolday IDs. Source: https://www.mara.gov.my/institusi-pendidikan-mara-lp/ . Apply migration 013 to rename already materialized institutions/community rooms and seed MRSM institution records without creating memberships or admin roles. The optional imported catalogue also receives missing MRSM entries; invalid snapshot fallback remains featured-only. Deploy the API, then web/iOS/Android client updates for full-name search aliases.

## Institution-specific logos

The existing three bundled logos remain. All three clients now resolve additional artwork by exact institution ID, not by a name or school-type guess. Missing logos use the original initials avatar. The reviewed official source registry is `shared/branding/institution-logo-sources.json` (IIUM and UPM); UniKL is pending approval per its official branding page. On an internet-enabled maintenance machine with Pillow installed, run `python3 scripts/import-institution-logo.py --fetch-known` to import the reviewed assets; check and commit both updated source JSON files after inspecting the artwork. For any other school or MRSM with verified and authorized local artwork, use `python3 scripts/import-institution-logo.py --id my-mrsm-dungun --file /path/to/logo.png` (replace the example with the actual matched ID and file). Standard build generators then bundle the logos offline for web, iOS and Android. No client makes requests to third-party logo hosts. Logos identify community groups and do not imply affiliation or endorsement.

Registration uses the same display prefixes on all three clients for bundled,
cached, and online records. Search accepts the original catalogue name, the
display abbreviation (including SJKC/SJKT), and the UIA/UIAM/IIUM aliases for
the unchanged `my-uia` record. Search still submits the selected stable
institution ID. This does not change group/notification logo selection,
introduce any image download, or certify additional official crests.

Joined room and directory screens use that same canonical display and alias
matching over the institutions already visible to the current session.
A legacy full name can match its displayed abbreviation, and UIAM/IIUM can
still find the authorized `my-uia` room. School-specific room names are left
unchanged. Rankings normalize the label of an institution only when the
API includes it in an authorized row. Asset selection remains exact-ID and
an unknown institution still shows initials.

Imported school snapshots match bundled MRSM entries by normalized school name
and state. An exact match keeps the imported ID and accepts both the original
full name and the MRSM abbreviation; records in different states remain
separate. This did not change the bundled snapshot, add logos, or run a live
migration.

For the web restart acceptance fixture, run
`node scripts/check-offline-catalogue-restart.mjs` from `apps/app` with
Playwright Chromium installed. It seeds a fictional imported catalogue through
the registration screen, closes and reopens the browser profile, and verifies
that the same institution can still be found and selected while the catalogue
request fails. It also verifies that a featured-only response cannot replace
the cached full catalogue. The fixture does not submit registration, use a live
API, or stand in for native offline tests.

### SD-074 institution prefix update

The catalogue and all three client name formatters now also shorten SEKOLAH MENENGAH SAINS (SMS), SEKOLAH AGAMA (SA), SEKOLAH MENENGAH RENDAH AGAMA (SMRA), SEKOLAH RENDAH AGAMA BERSEPADU (SRAB), SEKOLAH RENDAH AGAMA (SRA), and KOLEJ VOKASIONAL (KV). The longer SRAB prefix is matched before SRA. Original catalogue names remain searchable aliases, institution IDs and crests stay unchanged, and non-community group names remain intact. Additive migration 035 updates names of previously materialized institutions and community rooms only. It does not change grants, roles, membership, messages or historical migrations. Apply only through the reviewed production migration process, with exact-source CI, all-writer readiness, and a verified backup.
