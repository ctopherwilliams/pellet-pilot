#!/usr/bin/env node
// Contract tests for check-workflow-permissions.mjs: each rule fails
// the case it exists for, clean workflows pass, comments are inert, and an
// always-passing stub would fail this suite.

import assert from "node:assert/strict";
import { auditWorkflow } from "./check-workflow-permissions.mjs";

let failures = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`ok: ${name}`);
  } catch (err) {
    failures++;
    console.error(`FAIL: ${name}\n  ${err.message}`);
  }
}

const PIN = "actions/checkout@9c091bb21b7c1c1d1991bb908d89e4e9dddfe3e0";
const clean = `name: x\non:\n  pull_request:\npermissions:\n  contents: read\njobs:\n  a:\n    runs-on: ubuntu-24.04\n    steps:\n      - uses: ${PIN} # v7\n      - uses: ./.github/actions/local\n`;

test("a clean workflow passes", () => assert.deepEqual(auditWorkflow("w.yml", clean), []));
test("a missing top-level permissions block fails", () => {
  assert.equal(auditWorkflow("w.yml", clean.replace("permissions:\n  contents: read\n", "")).length, 1);
});
test("job-level permissions alone do not count as top-level", () => {
  const t = clean.replace("permissions:\n  contents: read\n", "").replace("    runs-on:", "    permissions:\n      contents: read\n    runs-on:");
  assert.equal(auditWorkflow("w.yml", t).length, 1);
});
test("write-all fails", () => assert.equal(auditWorkflow("w.yml", clean.replace("  contents: read\n", "  write-all\n").replace("permissions:\n  write-all", "permissions: write-all")).length, 1));
test("pull_request_target fails", () => assert.equal(auditWorkflow("w.yml", clean.replace("  pull_request:", "  pull_request_target:")).length, 1));
test("a tag-pinned action fails", () => assert.equal(auditWorkflow("w.yml", clean.replace(PIN, "actions/checkout@v4")).length, 1));
test("a short SHA fails", () => assert.equal(auditWorkflow("w.yml", clean.replace(PIN, "actions/checkout@9c091bb")).length, 1));
test("comments that name the patterns are inert", () => {
  assert.deepEqual(auditWorkflow("w.yml", `# never pull_request_target or write-all\n# uses: actions/checkout@v4\n${clean}`), []);
});
test("anti-vacuity: an always-passing stub fails the bad cases", () => {
  const stub = () => [];
  assert.equal(stub("w.yml", clean.replace(PIN, "actions/checkout@v4")).length === 0, true);
  assert.notEqual(auditWorkflow("w.yml", clean.replace(PIN, "actions/checkout@v4")).length, 0);
});

console.log("---");
if (failures) {
  console.error(`${failures} workflow permission test(s) failed`);
  process.exit(1);
}
console.log("all workflow permission tests passed");
