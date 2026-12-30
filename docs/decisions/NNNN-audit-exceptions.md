---
id: NNNN-audit-exceptions
title: List advisories without a usable fixed upgrade in an audit exception file with a review date
status: proposed
touches: .github/workflows/audit.yml, audit-exceptions.json, app/scripts/audit.mjs
date: 2026-12-28
issue: 123
supersedes: —
superseded-by: —
signed-by: —
---

## Context
`Audit` is red on `main` again with no change of ours (#123), a week after #116. On 2026-12-22 GitHub published six domutils advisories (two high: GHSA-42h4-gpjh-8xhf, GHSA-67qx-9g9r-35qr; four medium), all for domutils >=1.0.0 <=4.0.2, first patched in 4.1.0. domutils reaches us only as a dev dependency: webdriverio 10 (e2e) -> cheerio 1.2.0 -> domutils ^3.2.2, htmlparser2 ^10, cheerio-select 2.1.0 -> css-select ^5. cheerio 1.2.0 is its newest release; there is no 3.x fix. `npm audit --audit-level=high` on current `main` (bb68cc9, after #117): 21 advisories, 13 high, all from this chain.

Tried on 2026-12-28 under Node 22.24 (the CI major):
- An override of cheerio's tree to domutils ^4.1.2, domhandler ^6, htmlparser2 ^12, dom-serializer ^3.2 (css-select kept at 5): `npm audit --audit-level=high` passes, but cheerio throws `adapter.isTag is not a function` on every selector, in both its ESM and CJS builds. domutils 4 dropped API that css-select 5 needs.
- Also css-select ^7: cheerio-select 2.1.0 fails to load (`_compileToken` is gone).
- npm's own fix is a downgrade to webdriverio 8.46, which still depends on cheerio ^1.0.0-rc.12, the same chain.

So there is no fixed upgrade that works. Record 0003 names this case under "Revisit if", and record NNNN-parse5-override says another such advisory makes its option 3 worth its cost. This is the second time in a week.

webdriverio loads cheerio only in `element.getHTML()` (BiDi shadow-root path), through a dynamic `import("cheerio")`; the specs in `app/e2e/` do not call it. Nothing that ships in the app depends on these packages.

## Options
1. Leave `Audit` red until cheerio releases with domutils >=4.1 — kind: decline
2. Override cheerio's DOM stack to domutils 4.1 (as tried above) — kind: smaller (audit passes; cheerio is broken in the tree, `getHTML()` would throw)
3. An exception file (`audit-exceptions.toml` or similar) listing each advisory id with its package, reason and review date; a small script runs `npm audit --json` / `cargo audit --json`, fails on any high advisory not in the file and on any entry past its date; the workflow calls the script (workflow patch) — kind: full

Recommendation: 3, because it keeps every new advisory failing, names each exception with a date that forces a second look, and does not ship a broken package. Cost: the vulnerable domutils 3 stays in the dev tree until cheerio moves.

## Decision
Option 3, chosen by Averus89 on 2026-12-30 with a 👍 on the option's comment on #123 (`/answer 3`).

## Consequences
- `audit-exceptions.json` (repo root) lists each exception: `id` (GHSA or RUSTSEC; a cargo entry also matches an advisory's alias), `ecosystem` (npm or cargo), `package`, `reason`, `until` (YYYY-MM-DD, counts through that day) and `issue`. It starts with the two high domutils ids until 2027-01-31; the four medium ones do not fail at level high and are not listed.
- `app/scripts/audit.mjs` reads `npm audit --json` or `cargo audit --json` on stdin. It fails on an advisory with no entry (npm: high and critical, as `--audit-level=high` did; cargo: every vulnerability, as `cargo audit` did), on an entry past its date whether still reported or not, and on input that is not a report. An entry still in date that is no longer reported only warns. Tests: `app/scripts/audit.test.ts`.
- `.github/workflows/audit.yml` pipes both audits into the script, and also runs when the file or the script changes. The workflow change comes through the owner-approved patch path (nightshift record 0050).
- An expired entry turns the daily run red and reaches nightshift as `ci red`: fix it then, or renew it with a reason the owner sees in review.
- Cost of being wrong: an exception can hide a real risk. Here that is limited to dev-only e2e tooling that parses our own app's HTML.
- Reverse: delete the file and the script, and go back to `cargo audit` and `npm audit --audit-level=high` in the workflow.

## Revisit if
cheerio or webdriverio release a version that works with domutils >=4.1 (then remove the entries); an exception is renewed twice; a listed package reaches the shipped app.
