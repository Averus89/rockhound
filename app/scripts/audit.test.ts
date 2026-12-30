import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain JS module, run by Node in CI without a build step
import {
  cargoFindings,
  evaluate,
  npmFindings,
  parseExceptions,
} from "./audit.mjs";

const advisory = (id: string, severity: string, name = "domutils") => ({
  source: 1,
  name,
  dependency: name,
  title: `${id} title`,
  url: `https://github.com/advisories/${id}`,
  severity,
  range: "<=4.0.2",
});

// The shape of `npm audit --json`: a package's `via` holds advisories (objects)
// and the names of the packages it is vulnerable through (strings).
const NPM = {
  auditReportVersion: 2,
  vulnerabilities: {
    domutils: {
      name: "domutils",
      severity: "high",
      via: [
        advisory("GHSA-42h4-gpjh-8xhf", "high"),
        advisory("GHSA-qx47-vpjg-465w", "moderate"),
      ],
    },
    cheerio: { name: "cheerio", severity: "high", via: ["domutils"] },
    other: {
      name: "other",
      severity: "critical",
      via: [advisory("GHSA-aaaa-bbbb-cccc", "critical", "other")],
    },
  },
};

const CARGO = {
  vulnerabilities: {
    found: true,
    count: 1,
    list: [
      {
        advisory: {
          id: "RUSTSEC-2026-0001",
          aliases: ["GHSA-rust-rust-rust"],
          title: "t",
        },
        package: { name: "foo", version: "1.0.0" },
      },
    ],
  },
  warnings: { unmaintained: [{ advisory: { id: "RUSTSEC-2026-0002" } }] },
};

const entry = (id: string, until = "2027-01-31", ecosystem = "npm") => ({
  id,
  ecosystem,
  package: "domutils",
  reason: "no fixed upgrade",
  until,
  issue: 123,
});

describe("npmFindings", () => {
  it("returns each advisory at or above the level once, not the packages that only depend on it", () => {
    expect(npmFindings(NPM, "high").map((f: { id: string }) => f.id)).toEqual([
      "GHSA-42h4-gpjh-8xhf",
      "GHSA-aaaa-bbbb-cccc",
    ]);
  });

  it("includes moderate advisories at level moderate", () => {
    expect(npmFindings(NPM, "moderate")).toHaveLength(3);
  });

  it("refuses output that is not an audit report", () => {
    expect(() => npmFindings({ error: { code: "ENOLOCK" } }, "high")).toThrow(
      /ENOLOCK/,
    );
    expect(() => npmFindings({}, "high")).toThrow(/not .*npm audit/);
  });
});

describe("cargoFindings", () => {
  it("returns every vulnerability with its aliases and ignores warnings", () => {
    expect(cargoFindings(CARGO)).toEqual([
      expect.objectContaining({
        id: "RUSTSEC-2026-0001",
        aliases: ["GHSA-rust-rust-rust"],
        package: "foo",
      }),
    ]);
  });

  it("refuses output that is not an audit report", () => {
    expect(() => cargoFindings({})).toThrow(/not .*cargo audit/);
  });
});

describe("evaluate", () => {
  const findings = npmFindings(NPM, "high");
  const today = "2026-12-30";

  it("fails on an advisory that is not listed", () => {
    const r = evaluate(findings, [entry("GHSA-42h4-gpjh-8xhf")], "npm", today);
    expect(r.failures).toEqual([
      expect.stringContaining("GHSA-aaaa-bbbb-cccc"),
    ]);
  });

  it("passes when every advisory has an entry in date, through its last day", () => {
    const list = [
      entry("GHSA-42h4-gpjh-8xhf"),
      entry("GHSA-aaaa-bbbb-cccc", today),
    ];
    expect(evaluate(findings, list, "npm", today).failures).toEqual([]);
  });

  it("fails on an entry past its date, reported or not", () => {
    const list = [
      entry("GHSA-42h4-gpjh-8xhf", "2026-12-29"),
      entry("GHSA-aaaa-bbbb-cccc"),
      entry("GHSA-gone-gone-gone", "2026-12-01"),
    ];
    const r = evaluate(findings, list, "npm", today);
    expect(r.failures).toHaveLength(2);
    expect(r.failures.join("\n")).toMatch(/GHSA-42h4-gpjh-8xhf.*2026-12-29/);
    expect(r.failures.join("\n")).toMatch(/GHSA-gone-gone-gone/);
  });

  it("warns about an entry in date that is no longer reported", () => {
    const list = [
      entry("GHSA-42h4-gpjh-8xhf"),
      entry("GHSA-aaaa-bbbb-cccc"),
      entry("GHSA-gone-gone-gone"),
    ];
    const r = evaluate(findings, list, "npm", today);
    expect(r.failures).toEqual([]);
    expect(r.warnings).toEqual([
      expect.stringContaining("GHSA-gone-gone-gone"),
    ]);
  });

  it("does not let an entry of the other ecosystem cover a finding", () => {
    const r = evaluate(
      findings,
      [
        entry("GHSA-42h4-gpjh-8xhf", "2027-01-31", "cargo"),
        entry("GHSA-aaaa-bbbb-cccc"),
      ],
      "npm",
      today,
    );
    expect(r.failures).toEqual([
      expect.stringContaining("GHSA-42h4-gpjh-8xhf"),
    ]);
  });

  it("matches a cargo finding by an alias", () => {
    const r = evaluate(
      cargoFindings(CARGO),
      [entry("GHSA-rust-rust-rust", "2027-01-31", "cargo")],
      "cargo",
      today,
    );
    expect(r.failures).toEqual([]);
  });
});

describe("parseExceptions", () => {
  it("reads the list", () => {
    const text = JSON.stringify({ exceptions: [entry("GHSA-42h4-gpjh-8xhf")] });
    expect(parseExceptions(text)).toHaveLength(1);
  });

  it("refuses an entry without a reason, a valid date or a known ecosystem", () => {
    for (const bad of [
      { ...entry("GHSA-x"), reason: "" },
      { ...entry("GHSA-x"), until: "31.01.2027" },
      { ...entry("GHSA-x"), until: "2027-02-30" },
      { ...entry("GHSA-x"), ecosystem: "pip" },
      { ...entry("GHSA-x"), id: undefined },
    ]) {
      expect(() =>
        parseExceptions(JSON.stringify({ exceptions: [bad] })),
      ).toThrow();
    }
  });
});

// #135: #133 merged the script and the exception file without the workflow
// change, so Audit on main kept running plain `npm audit` and stayed red. The
// file and the script only count when the workflow feeds both audits to it.
describe("the Audit workflow", () => {
  // vitest runs from app/ (npm test, scripts/check.sh).
  const workflow = readFileSync(
    resolve(process.cwd(), "../.github/workflows/audit.yml"),
    "utf8",
  );

  it("hands both audit reports to this script", () => {
    expect(workflow).toMatch(
      /cargo audit --json[^\n]*\n\s*node app\/scripts\/audit\.mjs cargo/,
    );
    expect(workflow).toMatch(
      /npm audit --json[^\n]*\n\s*node scripts\/audit\.mjs npm --level high/,
    );
    expect(workflow).not.toMatch(/npm audit --audit-level/);
  });

  it("runs on a pull request that changes the exceptions or the script", () => {
    expect(workflow).toContain("- audit-exceptions.json");
    expect(workflow).toContain("- app/scripts/audit.mjs");
  });
});
