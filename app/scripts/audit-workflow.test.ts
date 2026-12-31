// #135: #133 merged audit-exceptions.json and audit.mjs without the workflow
// change, so Audit on main kept running plain `npm audit` and stayed red. The
// exception file only counts when the workflow's active steps feed both audits
// to the script. These tests run the workflow's own steps (its `run` scripts,
// as GitHub's bash runs them) against fake `npm`, `cargo` and `git` commands
// that print a chosen report or diff, and check what each step decides.
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// vitest runs from app/ (npm test, scripts/check.sh).
const REPO = resolve(process.cwd(), "..");
const WORKFLOW = readFileSync(
  join(REPO, ".github/workflows/audit.yml"),
  "utf8",
);

type Step = { name?: string; run?: string; workingDirectory?: string };

/** A block's lines under a `key:` line at `indent`, up to the next line at that indent or less. */
function block(lines: string[], key: string, indent: number): string[] {
  const head = " ".repeat(indent) + key + ":";
  const at = lines.findIndex((l) => l === head || l.startsWith(head + " "));
  if (at < 0) return [];
  const out: string[] = [];
  for (const l of lines.slice(at + 1)) {
    const lead = l.length - l.trimStart().length;
    if (l.trim() !== "" && lead <= indent) break;
    out.push(l);
  }
  return out;
}

/** The active steps of a job: comment lines are not steps, a `run: |` block is the script. */
function steps(job: string): Step[] {
  const lines = block(block(WORKFLOW.split("\n"), "jobs", 0), job, 2);
  const body = block(lines, "steps", 4);
  const found: Step[] = [];
  let step: Step | null = null;
  let run: string[] | null = null;
  for (const raw of body) {
    if (run && (raw.trim() === "" || raw.startsWith(" ".repeat(10)))) {
      run.push(raw.slice(10));
      continue;
    }
    if (run && step) step.run = run.join("\n").trimEnd() + "\n";
    run = null;
    if (/^\s*#/.test(raw) || raw.trim() === "") continue;
    let line = raw;
    if (line.startsWith("      - ")) {
      step = {};
      found.push(step);
      line = "        " + line.slice(8);
    }
    const m = /^ {8}([\w-]+):\s*(.*)$/.exec(line);
    if (!m || !step) continue;
    const [, k, v] = m;
    if (k === "name") step.name = v;
    if (k === "working-directory") step.workingDirectory = v;
    if (k === "run") {
      if (v === "|") run = [];
      else step.run = v + "\n";
    }
  }
  if (run && step) step.run = run.join("\n").trimEnd() + "\n";
  return found;
}

function step(job: string, name: string): Step {
  const s = steps(job).find((x) => x.name === name);
  if (!s?.run) throw new Error(`no active step "${name}" in job ${job}`);
  return s;
}

const sandboxes: string[] = [];
afterAll(() => {
  for (const dir of sandboxes) rmSync(dir, { recursive: true, force: true });
});

/**
 * A repo-shaped temp dir with the real script and a chosen exception file,
 * and bin/ with fake npm, cargo and git that print $FAKE_OUT and exit with
 * $FAKE_RC (as `npm audit` and `cargo audit` exit 1 when they find something).
 */
function sandbox(exceptions: unknown[]): string {
  const dir = mkdtempSync(join(tmpdir(), "audit-workflow-"));
  sandboxes.push(dir);
  mkdirSync(join(dir, "app/scripts"), { recursive: true });
  mkdirSync(join(dir, "bin"));
  mkdirSync(join(dir, "tmp"));
  copyFileSync(
    join(REPO, "app/scripts/audit.mjs"),
    join(dir, "app/scripts/audit.mjs"),
  );
  writeFileSync(
    join(dir, "audit-exceptions.json"),
    JSON.stringify({ exceptions }),
  );
  for (const tool of ["npm", "cargo", "git"]) {
    const f = join(dir, "bin", tool);
    writeFileSync(
      f,
      '#!/bin/sh\nprintf "%s" "$FAKE_OUT"\nexit "${FAKE_RC:-0}"\n',
    );
    chmodSync(f, 0o755);
  }
  return dir;
}

function runStep(
  dir: string,
  s: Step,
  fake: { out: string; rc?: number; event?: string },
) {
  const output = join(dir, "tmp", "github-output");
  writeFileSync(output, "");
  const r = spawnSync("bash", ["-e", "-c", s.run!], {
    cwd: join(dir, s.workingDirectory ?? "."),
    encoding: "utf8",
    env: {
      PATH: [
        join(dir, "bin"),
        dirname(process.execPath),
        process.env.PATH,
      ].join(":"),
      RUNNER_TEMP: join(dir, "tmp"),
      GITHUB_OUTPUT: output,
      GITHUB_EVENT_NAME: fake.event ?? "schedule",
      FAKE_OUT: fake.out,
      FAKE_RC: String(fake.rc ?? 0),
    },
  });
  return {
    status: r.status,
    log: r.stdout + r.stderr,
    output: readFileSync(output, "utf8"),
  };
}

const npmReport = (id: string, severity: string) =>
  JSON.stringify({
    auditReportVersion: 2,
    vulnerabilities: {
      domutils: {
        name: "domutils",
        severity,
        via: [
          {
            source: 1,
            name: "domutils",
            dependency: "domutils",
            title: `${id} title`,
            url: `https://github.com/advisories/${id}`,
            severity,
            range: "<=4.0.2",
          },
        ],
      },
      cheerio: { name: "cheerio", severity, via: ["domutils"] },
    },
  });

const cargoReport = (id: string, alias: string) =>
  JSON.stringify({
    vulnerabilities: {
      found: true,
      count: 1,
      list: [
        {
          advisory: { id, aliases: [alias], title: "t" },
          package: { name: "foo", version: "1.0.0" },
        },
      ],
    },
    warnings: {},
  });

const exception = (id: string, ecosystem: string, until: string) => ({
  id,
  ecosystem,
  package: ecosystem === "npm" ? "domutils" : "foo",
  reason: "test",
  until,
  issue: 135,
});

// Far from any real date, so these tests do not change outcome over time.
const IN_DATE = "2999-12-31";
const EXPIRED = "2000-01-01";

describe("the Audit workflow's npm audit step", () => {
  const s = () => step("npm", "npm audit");
  const HIGH = npmReport("GHSA-test-high-0001", "high");

  it("fails on a high advisory that audit-exceptions.json does not list", () => {
    const r = runStep(sandbox([]), s(), { out: HIGH, rc: 1 });
    expect(r.status, r.log).not.toBe(0);
    expect(r.log).toMatch(/GHSA-test-high-0001.*not in audit-exceptions/);
  });

  it("passes on a high advisory listed with a date not yet past", () => {
    const dir = sandbox([exception("GHSA-test-high-0001", "npm", IN_DATE)]);
    const r = runStep(dir, s(), { out: HIGH, rc: 1 });
    expect(r.status, r.log).toBe(0);
  });

  it("fails on a listed advisory whose entry has expired", () => {
    const dir = sandbox([exception("GHSA-test-high-0001", "npm", EXPIRED)]);
    const r = runStep(dir, s(), { out: HIGH, rc: 1 });
    expect(r.status, r.log).not.toBe(0);
    expect(r.log).toMatch(/expired/);
  });

  it("keeps the level at high: an unlisted moderate advisory passes, a critical one fails", () => {
    const moderate = npmReport("GHSA-test-mod-0001", "moderate");
    expect(runStep(sandbox([]), s(), { out: moderate, rc: 1 }).status).toBe(0);
    const critical = npmReport("GHSA-test-crit-0001", "critical");
    expect(runStep(sandbox([]), s(), { out: critical, rc: 1 }).status).not.toBe(
      0,
    );
  });

  it("fails when npm audit wrote no report", () => {
    const r = runStep(sandbox([]), s(), { out: "", rc: 1 });
    expect(r.status, r.log).not.toBe(0);
  });
});

describe("the Audit workflow's cargo audit step", () => {
  const s = () => step("cargo", "cargo audit");
  const VULN = cargoReport("RUSTSEC-2999-0001", "GHSA-test-rust-0001");

  it("fails on a vulnerability that audit-exceptions.json does not list", () => {
    const r = runStep(sandbox([]), s(), { out: VULN, rc: 1 });
    expect(r.status, r.log).not.toBe(0);
  });

  it("passes on a vulnerability listed in date, also by an alias", () => {
    for (const id of ["RUSTSEC-2999-0001", "GHSA-test-rust-0001"]) {
      const dir = sandbox([exception(id, "cargo", IN_DATE)]);
      expect(runStep(dir, s(), { out: VULN, rc: 1 }).status).toBe(0);
    }
  });

  it("fails on an expired entry and when cargo audit wrote no report", () => {
    const dir = sandbox([exception("RUSTSEC-2999-0001", "cargo", EXPIRED)]);
    expect(runStep(dir, s(), { out: VULN, rc: 1 }).status).not.toBe(0);
    expect(runStep(sandbox([]), s(), { out: "", rc: 1 }).status).not.toBe(0);
  });
});

describe("the Audit workflow's scope", () => {
  const cases: [string, string][] = [
    ["npm", "Does this run concern npm dependencies?"],
    ["cargo", "Does this run concern Cargo dependencies?"],
  ];

  for (const [job, name] of cases) {
    const s = () => step(job, name);

    it(`${job}: a pull request that changes the exceptions or the script runs the audit`, () => {
      for (const path of ["audit-exceptions.json", "app/scripts/audit.mjs"]) {
        const r = runStep(sandbox([]), s(), {
          out: `README.md\n${path}\n`,
          event: "pull_request",
        });
        expect(r.output, `${job} for ${path}`).toContain("run=true");
      }
    });

    it(`${job}: a pull request that changes none of its files does not`, () => {
      const r = runStep(sandbox([]), s(), {
        out: "README.md\n",
        event: "pull_request",
      });
      expect(r.output).not.toContain("run=true");
    });

    it(`${job}: the daily run always audits`, () => {
      const r = runStep(sandbox([]), s(), { out: "", event: "schedule" });
      expect(r.output).toContain("run=true");
    });
  }

  it("the pull_request trigger includes the exceptions and the script", () => {
    const on = block(WORKFLOW.split("\n"), "on", 0);
    const paths = block(block(on, "pull_request", 2), "paths", 4)
      .filter((l) => !/^\s*#/.test(l))
      .map((l) => l.trim().replace(/^- /, "").replace(/^"|"$/g, ""));
    expect(paths).toEqual(
      expect.arrayContaining([
        "audit-exceptions.json",
        "app/scripts/audit.mjs",
      ]),
    );
  });
});
