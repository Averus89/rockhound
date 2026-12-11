---
id: NNNN-audit-on-schedule
title: Audit dependencies daily on main and on dependency changes, not on every PR
status: accepted
touches: .github/workflows, .github/dependabot.yml
date: 2026-12-11
issue: 95
supersedes: —
superseded-by: —
signed-by: Averus89
---

## Context
`cargo audit` and `npm audit` ran as a job of `CI` on every PR, and `release` needed that job. The job's result depends on the advisory databases, not on the PR: on 2026-11-23, 12-03 and 12-10 every open PR went red with no change of ours, and `main` would have failed too (issue #95; #78 fixed one round by hand). All three rounds were vulnerabilities with a fixed version (url, cookie, serde_json, cross-spawn, ws); "unmaintained" notices only warn.

## Options
1. Keep the audit in `CI`, bump by hand each time — kind: decline (three red weeks in three)
2. Keep it in `CI` and list advisories without a fixed upgrade in an ignore file with a review date — kind: smaller (none of the three rounds was such an advisory; no PR would have stayed green)
3. Own workflow `Audit`: daily on `main`, and on a PR only for the ecosystem whose manifest or lock file it changes; a red run on `main` is reported as an issue — kind: full

Recommendation: 3, because an advisory is a fact about `main`, and it is the only option under which a PR that touches no dependency stays green.

## Decision
Option 3. Proposed by the implementer of #95, where the owner asked to choose one; signed by Averus89 on 2026-12-11 with a 👍 on the record's comment on #95, after approving the workflow patch.

## Consequences
- `.github/workflows/audit.yml` holds the two audits; `CI` has no `audit` job and `release` no longer waits for one. A release can go out while an advisory is open; it is at most a day old as a finding and has its issue.
- The report is the red scheduled run: nightshift opens `ci red: Audit on main` for it and starts a repair (nightshift record 0047), and GitHub mails the owner. The workflow itself writes no issue and keeps a read-only token.
- A PR that changes a manifest or lock file is still gated, by its own ecosystem only: a Dependabot npm PR no longer fails on a Rust advisory.
- Dependabot leaves two things to a person (`.github/dependabot.yml`): `windows` stays on the version `windows-capture` uses, and Tauri minors are bumped by hand, Rust and npm in one PR.
- Reverse: move the two steps back into `ci.yml` and add `audit` to `release.needs`.

## Revisit if
nightshift stops routing this repo or its `ci red` repair is turned off (then the workflow must open the issue itself); a release ships with an advisory that was open for more than a day; advisories without a fixed upgrade start to fail the audit (then add the ignore file with review dates).
