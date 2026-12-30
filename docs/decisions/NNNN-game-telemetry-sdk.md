---
id: NNNN-game-telemetry-sdk
title: Adopt the official Star Citizen telemetry SDK under its Developer Terms, optional and off by default
status: proposed
date: 2026-12-28
issue: 125
supersedes: —
superseded-by: —
signed-by: —
touches: app/src-tauri, app/src, .github/workflows, THIRD_PARTY_NOTICES.md, README.md, site, docs/primitives.yaml
---

## Context
Issue #125 asks for an optional link to the game's local telemetry service (`GameTelemetryService`, `127.0.0.1:2942`, off by default in the game, passphrase per call). It would set the space / planet switch by itself, pause the scan loop outside gameplay and put place and ship on History rows. The telemetry schema has no signature value, so the HUD reader (record 0002) stays.

The service and its Rust crates come from https://github.com/cig-oss/starcitizen-sdk. Read on 2026-12-28 at tag `sc-5.0.5`, commit `00ce583`: `LICENSE`, `NOTICE`, `docs/telemetry-service.md`, `docs/rust-crates.md`, `types.proto`.

The SDK is under the "Star Citizen Developer Terms and Licence", a source-available licence, not an open-source one. What its text says that matters here (this is a reading by an agent, not legal advice):

- **How it is accepted** (§1): "by selecting 'I agree' or exercising these rights after notice. Browsing alone does not count." Adding the crates as a dependency and shipping a build that connects is acceptance. There is no form to sign, so the first commit that adds the dependency is the one-way step.
- **Who it binds** (§4–5): whoever will "develop, test, distribute or operate a tool that connects to Star Citizen". That person "must be at least 18" and accept the terms "before integrating". Players of the finished app do not register.
- **What the developer promises** (§4): integrate "through interfaces RSI expressly designates"; "Do not automate gameplay, ... change game files or game state directly, bypass security, intercept communications, scrape services, ... or access hidden data or other players' information." Before installation, explain what the tool does, its limits and how it uses data; give a support and a privacy contact.
- **Data** (§5): telemetry stays on the player's device; no pooling across players; explain "purposes, recipients, retention and deletion"; report a suspected compromise to RSI Support within 24 hours.
- **Free** (§2): no fees, ads, sponsorship or paywalls; donations only under the stated rules. **Branding** (§3): own name, and a statement that the project is independent and "neither endorsed nor supported by RSI or Cloud Imperium Games".
- **Copies** (§1): include the licence and notices with every copy, identify changes, do not put conflicting restrictions on RSI's parts. Rockhound's own code stays PolyForm Noncommercial; the SDK parts keep RSI's licence.
- **End** (§6): the developer "may stop at any time"; RSI may retire interfaces or end permission, and then the affected use is removed and users are told. Some duties survive.
- **Scope** (§8): "These terms prevail only for expressly permitted uses. RSI's Terms of Service and EULA otherwise govern accounts, purchases and play."

The open point is how §4 meets what Rockhound already does outside the SDK:

- The app reads the HUD from a screen capture. That is data shown to the player, not an RSI-designated interface. §8 suggests it stays under the Terms of Service as today, but the text does not say so.
- `sigextract` reads the signature table out of `Data.p4k`. It changes no game file. Whether a table inside the game archive is "hidden data" is not defined in the licence. This is the one place where a promise in §4 and an existing tool of the same developer in the same repo may contradict each other.

Upstream has two open licence questions (cig-oss/starcitizen-sdk#12 from 2026-12-19, #30 from 2026-12-23). Neither had an answer from CIG on 2026-12-28.

Costs of the dependency itself, from the issue and checked in the SDK: a git dependency pinned to one tag (the crates are not on crates.io); `protoc` on PATH in every CI job that compiles the app; `tokio`, `tonic` 0.14 and `prost` 0.14 in the app; a schema that "may change between game patches without notice".

## Options
1. Do not adopt the SDK now. Rockhound stays as in v0.9.0; the issue closes with this record. — kind: decline
2. Ask CIG first: the owner posts one question upstream about screen capture and reading `Data.p4k` next to an SDK integration. No dependency and no code until CIG answers or the owner decides on a set date. — kind: smaller
3. Accept the Developer Terms for Rockhound and build the link as issue #125 describes, with the build rules below. — kind: full

Recommendation: 2, because acceptance binds the owner personally and cannot be taken back as cleanly as a code change, the gain is three conveniences and not a new capability, and one public question costs a few minutes. The weak side of 2: CIG has not answered the other licence questions in nine days, so it needs a date after which the owner picks 1 or 3 without an answer.

Build rules if option 3 is chosen (they answer questions 2–4 of the issue; each is a two-way choice inside the one-way one):

- **Off by default, no trace when off.** With the link off, no telemetry code runs and no connection is tried. A frame the app cannot use, a wrong passphrase or a missing game degrades to "no telemetry" and never stops the reader.
- **Localhost only.** The address is fixed to `127.0.0.1:2942`; no setting for another host.
- **Passphrase** (question 2): kept in Windows Credential Manager through the `windows` crate the app already has, never in `settings.json`, logs, debug bundles or glyph packs. On other systems (development and e2e only) it is held in memory for the session.
- **Space or planet** (question 3): one pure function from a frame to `Location`, tested on capture files. The starting rule, not yet confirmed: `Planet` when the vehicle's `altitude` (above sea level; the schema says "only set near a planet") is present, otherwise `Space`. `radar_altitude` is a different field and is not used: upstream bug #24 reports that it reads `FLT_MAX` in space, and `FLT_MAX` is a finite number, so a "finite" test would not catch it. Any value read from a frame that is not finite or is `FLT_MAX` counts as missing. No vehicle frame (on foot, or upstream bug #21 for some ground vehicles) leaves the manual value as it is. The manual switch stays and overrides. Where "near a planet" starts (low orbit, an asteroid field next to a moon) is unknown: the rule is final only after one session recorded by the owner, and auto location is not released before that.
- **Gating** (question 4): the scan pauses only on `game.state` other than in-game and on `menu_open`. No gating on `operator_mode` until a recorded session shows a signature is never on screen outside `SCANNING` / `MINING` / `SALVAGE`: a missed read costs the player more than a wasted crop.
- **Data kept**: place and ship names on History rows, on the player's machine, deleted with the row. `player_name` is never stored. Nothing from telemetry leaves the machine.
- **Notices before the first build with the dependency**: the SDK `LICENSE` and `NOTICE` in `THIRD_PARTY_NOTICES.md` and in the installer; README and site state what the tool does, its limits, its data use, a support and a privacy contact, and that the project is independent and neither endorsed nor supported by RSI or CIG.
- **No game actions.** `TriggerGameAction` is not called anywhere.

## Decision
Option 2, chosen by the owner (Averus89) on 2026-12-28 with a 👍 on that option in issue #125. The question to CIG is cig-oss/starcitizen-sdk#41: its opening post asks about reading the player's own screen, its first comment about `sigextract` reading `Data.p4k` and shipping the signature table. No SDK dependency and no telemetry code until CIG answers or the owner decides otherwise. Re-check on 2027-01-25: with no answer by then, the owner chooses between options 1 and 3. The record stays `proposed`: the Developer Terms are not accepted.

## Consequences
Option 1: nothing changes; the `TODO.md` item "Detect space vs planet automatically" stays open for another route (HUD cue).

Option 2: the issue waits on CIG. The cost is time; nothing is built that would have to be removed.

Option 3: the owner is bound by the Developer Terms for Rockhound from the first commit with the dependency. Each game patch needs a tag bump next to the `sigextract` refresh. CI needs `protoc` (a workflow change the owner approves). The work splits into: the `telemetry` module with settings, status and CI; auto location; scan gating; place and ship in History; README and site. If the reading of §4 turns out wrong, the cost is the owner's standing with RSI, not only this feature. To reverse: remove the dependency and the module, ship a release without them, tell players the link is gone (§6); the duties that survive in §6 stay.

## Revisit if
CIG answers cig-oss/starcitizen-sdk#41 (the owner's question), #12 or #30 in a way that changes the reading of §4 or §5; the licence text changes; telemetry gains the signature value (upstream #2, #28, or cig-oss/starcitizen-sdk#40, the request the owner filed on 2026-12-28 for the signature of the player's own ping), which would make the link a replacement for the reader and not an addition; or RSI retires the interface.
