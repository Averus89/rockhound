# Decisions

Format: `TEMPLATE.md`.

- `proposed` — evidence of thinking, does not bind; cite it.
- `accepted` — binds; contradicting it needs the evidence its "Revisit if" names.
- `superseded` — kept for history; the newer record sets `supersedes:`, this one gets `superseded-by:`.

Write a record for anything hard to reverse: data shape, public contracts, dependencies, auth, CI, deploy, costs.

| id | title | status | touches |
|---|---|---|---|
| 0001 | [Record decisions in docs/decisions](0001-record-decisions.md) | accepted | all |
| 0002 | [Match the HUD font to templates instead of general OCR](0002-template-matching-not-ocr.md) | accepted | crates/rockhound-core |
| 0003 | [Audit dependencies daily on main and on dependency changes, not on every PR](0003-audit-on-schedule.md) | accepted | .github/workflows, .github/dependabot.yml |
| 0004 | [Override cheerio's parse5 to 8.x until cheerio depends on a fixed parse5](0004-parse5-override.md) | proposed | app/package.json, app/package-lock.json |
| 0005 | [List advisories without a usable fixed upgrade in an audit exception file with a review date](0005-audit-exceptions.md) | proposed | .github/workflows/audit.yml, audit-exceptions.json, app/scripts/audit.mjs |
| 0006 | [Adopt the official Star Citizen telemetry SDK under its Developer Terms, optional and off by default](0006-game-telemetry-sdk.md) | proposed | app/src-tauri, app/src, .github/workflows, THIRD_PARTY_NOTICES.md, README.md, site, docs/primitives.yaml |
