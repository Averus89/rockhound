---
id: NNNN-parse5-override
title: Override cheerio's parse5 to 8.x until cheerio depends on a fixed parse5
status: proposed
touches: app/package.json, app/package-lock.json
date: 2026-12-22
issue: 116
supersedes: —
superseded-by: —
signed-by: —
---

## Context
On 2026-12-22 `Audit` went red on `main` with no change of ours (#116): GHSA-wp8c-jm64-5g84, high, parse5 >=7.0.0 <8.1.1 (denial of service through incorrect low-surrogate pairing). parse5 7 reaches us only as a dev dependency: webdriverio 10 (e2e) -> cheerio 1.2.0 -> parse5 ^7.3.0, parse5-htmlparser2-tree-adapter ^7.1.0, parse5-parser-stream ^7.1.2. cheerio 1.2.0 (2026-01-23) is its newest release, so there is no fixed version inside its ranges. npm's own fix is a downgrade to webdriverio 8.46. This is the case record 0003 names under "Revisit if": an advisory without a fixed upgrade that fails the audit.

webdriverio loads cheerio only in `element.getHTML()`, through a dynamic `import("cheerio")`; the e2e specs in `app/e2e/` do not call it. jsdom (unit tests) already uses parse5 8.1.1. Nothing that ships in the app depends on any of these packages.

## Options
1. Leave `Audit` red until cheerio or webdriverio release with parse5 ^8 — kind: decline (main stays red for an unknown time, and a second advisory hides behind the first)
2. An npm `overrides` entry for cheerio only: parse5 ^8.1.1, parse5-htmlparser2-tree-adapter ^8.0.2, parse5-parser-stream ^8.1.1 (PR #117) — kind: smaller
3. Add the audit exception file record 0003 describes: advisories without a fixed upgrade listed with a review date, the workflow reads it — kind: full (a general mechanism and a workflow patch, and it keeps the vulnerable parse5 in the tree)

Recommendation: 2, because it removes the vulnerable version instead of hiding it, changes two dev-only files, and is undone by deleting one block. The cost is that cheerio runs a parse5 major above the range it declares; parse5 8 is ESM-only and the 8.x tree adapter uses domhandler 6 while cheerio uses domhandler 5.

## Decision
<the option chosen, by whom, when>

## Consequences
- `app/package.json` has an `overrides.cheerio` block; the tree has one parse5 (8.1.1). `npm audit --audit-level=high` passes; 18 moderate advisories remain whose only fix is a wdio major downgrade.
- Checked: cheerio loads and parses under Node 22 (the CI version) through its ESM and CJS builds; `scripts/check.sh` and the PR's e2e pass. Not checked: `getHTML()` itself, which no spec uses. Cost of being wrong: an e2e that starts to use `getHTML()` could fail inside cheerio; it would fail loudly in CI, not in the shipped app.
- Under Node 20.0–22.11 cheerio's CommonJS build cannot `require()` the ESM-only parse5 8; webdriverio uses the ESM build, and CI runs Node 22.
- Reverse: delete the `overrides` block and run `npm install` in `app/`.

## Revisit if
cheerio or webdriverio release a version that depends on parse5 >=8.1.1 (then remove the override); an e2e spec starts to use `getHTML()` and fails in cheerio; another advisory without a fixed upgrade appears (then option 3 is worth its cost).
