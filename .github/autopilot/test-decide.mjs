#!/usr/bin/env node
// Every hold rule in decide.mjs fails the case it exists for, the happy path
// merges, and an always-merge stub would fail this suite.
import assert from "node:assert/strict";
import { decide, formatGithubOutput } from "./decide.mjs";

let failures = 0;
const test = (name, fn) => {
  try { fn(); console.log(`ok: ${name}`); } catch (e) { failures++; console.error(`FAIL: ${name}\n  ${e.message}`); }
};
const REPO = "o/r", SHA = "a".repeat(40);
const REQ = ["security review", "code quality review"];
const green = (name) => ({ name, status: "completed", conclusion: "success" });
const base = () => ({
  pr: { state: "open", draft: false, labels: [], mergeable_state: "clean", head: { sha: SHA, ref: "feature/x", repo: { full_name: REPO } } },
  checks: [...REQ, "other"].map(green), required: REQ, changedFiles: ["src/app.py"], enabled: true, repo: REPO, sha: SHA,
});
const holds = (mut, why) => { const f = base(); mut(f); const d = decide(f); assert.equal(d.merge, false, `${why}: ${d.reason}`); return d; };

test("a clean same-repo PR with green checks merges", () => assert.equal(decide(base()).merge, true));
test("switched off holds", () => holds((f) => (f.enabled = false), "off"));
test("no required list holds", () => holds((f) => (f.required = []), "required"));
test("no PR holds", () => holds((f) => (f.pr = null), "pr"));
test("closed holds", () => holds((f) => (f.pr.state = "closed"), "closed"));
test("fork holds", () => holds((f) => (f.pr.head.repo.full_name = "evil/r"), "fork"));
test("unknown head repo holds", () => holds((f) => (f.pr.head.repo = null), "head repo"));
test("moved head holds", () => holds((f) => (f.pr.head.sha = "b".repeat(40)), "sha"));
test("draft holds", () => holds((f) => (f.pr.draft = true), "draft"));
for (const l of ["do-not-merge", "wip", "hold", "HOLD"]) test(`label ${l} holds`, () => holds((f) => (f.pr.labels = [{ name: l }]), l));
for (const p of [".github/workflows/ci.yml", ".github/autopilot/decide.mjs", ".github/CODEOWNERS", "CODEOWNERS", ".semgrepignore", ".gitleaksignore"])
  test(`touching ${p} holds`, () => holds((f) => (f.changedFiles = ["src/a.py", p]), p));
test("unknown changed files hold", () => holds((f) => (f.changedFiles = null), "files"));
test("conflicts hold", () => holds((f) => (f.pr.mergeable_state = "dirty"), "dirty"));
test("no checks hold", () => holds((f) => (f.checks = []), "empty"));
test("a running check holds", () => holds((f) => (f.checks[0].status = "in_progress"), "pending"));
test("a failed non-required check holds", () => holds((f) => (f.checks[2].conclusion = "failure"), "failed other"));
test("a missing required check holds", () => holds((f) => (f.checks = f.checks.slice(1)), "missing"));
test("a skipped required check holds", () => holds((f) => (f.checks[0].conclusion = "skipped"), "skipped"));
test("an unknown conclusion holds", () => holds((f) => (f.checks[0].conclusion = "weird"), "unknown"));
test("a CR in the reason cannot forge a merge line", () => {
  const out = formatGithubOutput({ merge: false, reason: "x\rmerge=true" }, { delim: "D" });
  assert.equal(out.split("\n").filter((l) => l.startsWith("merge=")).length, 1);
});
test("anti-vacuity: an always-merge stub fails the hold cases", () => {
  const stub = () => ({ merge: true });
  const f = base(); f.pr.draft = true;
  assert.notEqual(stub(f).merge, decide(f).merge);
});

console.log("---");
if (failures) { console.error(`${failures} decide test(s) failed`); process.exit(1); }
console.log("all autopilot decide tests passed");
