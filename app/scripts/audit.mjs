// Dependency audit with dated exceptions (docs/decisions: NNNN-audit-exceptions).
//
//   npm audit --json | node app/scripts/audit.mjs npm
//   cargo audit --json | node app/scripts/audit.mjs cargo
//
// Reads the audit's JSON report on stdin and fails (exit 1) on:
//   - an advisory at or above the level (npm: high; cargo: every vulnerability,
//     as `cargo audit` itself fails) that has no entry in audit-exceptions.json;
//   - an entry of that ecosystem past its `until` date, reported or not;
//   - input that is not an audit report (the audit could not run).
// An entry in date that the audit no longer reports only warns: remove it.
//
// Options: --exceptions <path> (default: audit-exceptions.json at the repo
// root), --level <moderate|high|critical> (npm only), --today <YYYY-MM-DD>.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = new URL("../../", import.meta.url);
const SEVERITY = ["info", "low", "moderate", "high", "critical"];
const ECOSYSTEMS = ["npm", "cargo"];

/**
 * @typedef {{ id: string, aliases: string[], package: string, severity: string, title: string }} Finding
 * @typedef {{ id: string, ecosystem: string, package: string, reason: string, until: string, issue?: number }} Exception
 */

/**
 * The advisories in an `npm audit --json` report at or above `level`, once
 * each. Packages that are vulnerable only through another package (a string
 * in `via`) add nothing: their advisory is listed under that package.
 * @param {any} report
 * @param {string} level
 * @returns {Finding[]}
 */
export function npmFindings(report, level) {
  if (report?.error) {
    throw new Error(
      `npm audit failed: ${report.error.code ?? ""} ${report.error.summary ?? ""}`.trim(),
    );
  }
  if (!report || typeof report.vulnerabilities !== "object") {
    throw new Error("input is not an `npm audit --json` report");
  }
  const min = SEVERITY.indexOf(level);
  if (min < 0) throw new Error(`unknown level: ${level}`);
  /** @type {Map<string, Finding>} */
  const found = new Map();
  for (const vuln of Object.values(report.vulnerabilities)) {
    for (const via of /** @type {any} */ (vuln).via ?? []) {
      if (typeof via !== "object") continue;
      if (SEVERITY.indexOf(via.severity) < min) continue;
      const id =
        String(via.url ?? via.source)
          .split("/")
          .pop() ?? "";
      if (!found.has(id)) {
        found.set(id, {
          id,
          aliases: [],
          package: via.name,
          severity: via.severity,
          title: via.title ?? "",
        });
      }
    }
  }
  return [...found.values()];
}

/**
 * The vulnerabilities in a `cargo audit --json` report. Warnings
 * (unmaintained, yanked) are left out, as `cargo audit` only warns on them.
 * @param {any} report
 * @returns {Finding[]}
 */
export function cargoFindings(report) {
  const list = report?.vulnerabilities?.list;
  if (!Array.isArray(list))
    throw new Error("input is not a `cargo audit --json` report");
  return list.map((v) => ({
    id: v.advisory.id,
    aliases: v.advisory.aliases ?? [],
    package: v.package.name,
    severity: "vulnerability",
    title: v.advisory.title ?? "",
  }));
}

/**
 * @param {string} text the contents of audit-exceptions.json
 * @returns {Exception[]}
 */
export function parseExceptions(text) {
  const list = JSON.parse(text).exceptions;
  if (!Array.isArray(list))
    throw new Error("audit-exceptions.json: `exceptions` must be a list");
  for (const [i, e] of list.entries()) {
    const at = `audit-exceptions.json, entry ${i + 1}`;
    for (const key of ["id", "package", "reason"]) {
      if (typeof e[key] !== "string" || !e[key].trim())
        throw new Error(`${at}: \`${key}\` is required`);
    }
    if (!ECOSYSTEMS.includes(e.ecosystem)) {
      throw new Error(
        `${at}: \`ecosystem\` must be one of ${ECOSYSTEMS.join(", ")}`,
      );
    }
    if (!isDate(e.until))
      throw new Error(`${at}: \`until\` must be a date YYYY-MM-DD`);
  }
  return list;
}

/** @param {unknown} s */
function isDate(s) {
  return (
    typeof s === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    new Date(`${s}T00:00:00Z`).toISOString().startsWith(s)
  );
}

/**
 * @param {Finding[]} findings
 * @param {Exception[]} exceptions
 * @param {string} ecosystem
 * @param {string} today YYYY-MM-DD; an entry counts through its `until` day
 * @returns {{ failures: string[], warnings: string[], excepted: string[] }}
 */
export function evaluate(findings, exceptions, ecosystem, today) {
  const mine = exceptions.filter((e) => e.ecosystem === ecosystem);
  const failures = [];
  const warnings = [];
  const excepted = [];
  const used = new Set();
  for (const f of findings) {
    const e = mine.find((x) => x.id === f.id || f.aliases.includes(x.id));
    const what = `${f.id} (${f.package}, ${f.severity}): ${f.title}`;
    if (!e) {
      failures.push(`${what}: not in audit-exceptions.json`);
      continue;
    }
    used.add(e);
    if (e.until < today) continue; // reported below with the other expired entries
    excepted.push(`${what}: excepted until ${e.until} (${e.reason})`);
  }
  for (const e of mine) {
    if (e.until < today) {
      failures.push(
        `${e.id} (${e.package}): exception expired on ${e.until}; fix it, or renew the entry with a reason`,
      );
    } else if (!used.has(e)) {
      warnings.push(
        `${e.id} (${e.package}): no longer reported; remove its entry from audit-exceptions.json`,
      );
    }
  }
  return { failures, warnings, excepted };
}

/** @param {string[]} argv */
function main(argv) {
  const [ecosystem, ...rest] = argv;
  if (!ECOSYSTEMS.includes(ecosystem)) {
    throw new Error(
      "usage: audit.mjs npm|cargo [--exceptions F] [--level L] [--today YYYY-MM-DD] < report.json",
    );
  }
  /** @type {Record<string, string>} */
  const opts = {};
  for (let i = 0; i < rest.length; i += 2) {
    if (!rest[i].startsWith("--") || rest[i + 1] === undefined)
      throw new Error(`bad option: ${rest[i]}`);
    opts[rest[i].slice(2)] = rest[i + 1];
  }
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  if (!isDate(today)) throw new Error(`--today must be a date YYYY-MM-DD`);
  const input = readFileSync(0, "utf8");
  if (!input.trim())
    throw new Error("no audit report on stdin (did the audit run?)");
  const report = JSON.parse(input);
  const findings =
    ecosystem === "npm"
      ? npmFindings(report, opts.level ?? "high")
      : cargoFindings(report);
  const exceptions = parseExceptions(
    readFileSync(
      opts.exceptions ?? fileURLToPath(new URL("audit-exceptions.json", ROOT)),
      "utf8",
    ),
  );
  const { failures, warnings, excepted } = evaluate(
    findings,
    exceptions,
    ecosystem,
    today,
  );
  for (const line of excepted) console.log(`excepted: ${line}`);
  for (const line of warnings) console.log(`::warning::${line}`);
  for (const line of failures) console.log(`::error::${line}`);
  console.log(
    `${ecosystem} audit: ${findings.length} finding(s), ${excepted.length} excepted, ${failures.length} failure(s)`,
  );
  return failures.length ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    console.error(`::error::${err instanceof Error ? err.message : err}`);
    process.exitCode = 1;
  }
}
