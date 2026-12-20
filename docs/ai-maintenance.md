# Schoolday backlog and AI maintenance

The canonical backlog is `.memory/implementation-backlog.json`. Run `node scripts/backlog.mjs` to validate and count tasks; use `--next --platform=web`, `--next --platform=android` or `--next --platform=ios` to inspect each platform queue. A partial implementation is not acceptance or release evidence.

Automatic selection requires exactly one supported platform: `web`, `android`,
or `ios`. Cross-platform and unknown platform labels remain visible in manual
dependency plans and report `platform_out_of_scope` in the task explanation.

## Central Codex runner

The owner-controlled `aidilazharo/run` launcher prioritizes ATGV VSIX and retained errors, then Schoolday current-main CI repairs and dependency-ready, explicitly opted-in backlog work. Web, Android and iOS source permissions are separately scoped. Native tasks SD-048 and SD-049 cover presentation and accessibility only. Identity, safeguarding, financial, migrations, signing and device-control changes remain gated.

Candidate code is prepared in a non-root sandbox, independently regressed on the server, and checked in the **Codex candidate checks** GitHub workflow on an exact-SHA temporary `codex-validation/` ref. Only the selected platform runs, without deployment or signing credentials. The controller serializes Schoolday proposals and checks main has not moved before fast-forwarding it. Validation refs are removed with an exact-SHA lease; no pull request or release is created for validation. The existing hourly publishing workflow remains separate.

An independently tested automatic source implementation stays partial / acceptance_pending until task-specific acceptance is recorded. Native simulator tests are not physical-device or store acceptance. Never mark an item verified or released without the required evidence.

## Issue reporting

Adults testing fictional data can use Profile > Report a technical issue. This opens a public GitHub issue form; no logs or user data are uploaded automatically. Never report real student data, names, messages, credentials or safeguarding concerns in public issues. The controller accepts bounded diagnostics rather than instructions embedded in issues or logs.

Server prerequisites: the dedicated Codex review account, GitHub CLI authorization to create/delete validation refs and dispatch/read Actions runs, and the independent Linux regression environment. If these prerequisites fail, the controller must defer rather than push unverified source.

## Continuous platform repair

The central launcher attempts ATGV VSIX first, then checks Schoolday platform development CI independently of unrelated project test results. Missing exact-main development builds are dispatched without waiting for hourly publication. Platform source fixes still require independent candidate regression and CI; publishing remains a separate hourly activity.
