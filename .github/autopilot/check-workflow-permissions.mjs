#!/usr/bin/env node
// Workflow permission rules for the security review (reviews.yml).
// Usage: node check-workflow-permissions.mjs <workflow files...>
// Only the workflow files a PR changes are passed in, so older workflows in
// the repo are judged when they are next edited, not all at once.
//
// Every workflow here runs with a GITHUB_TOKEN, and four of them can push,
// merge or deploy. These rules keep what a token can do explicit, so a pull
// request that quietly widens it turns the security review red instead of
// merging on green:
//
//   1. Every workflow declares a top-level `permissions:` block. Without one
//      the token falls back to the repository default, which a settings
//      change can widen without any diff here.
//   2. No `write-all`. Name the scopes a job needs.
//   3. No `pull_request_target`. It runs with secrets and a write token on
//      the base branch's context while checking out whatever the PR says.
//   4. Every third-party action is pinned to a full 40-hex commit SHA. A tag
//      can be moved by whoever controls it.
//
// Expression injection (an untrusted `${{ github.event... }}` spliced into a
// `run:` script) is actionlint's job and runs next to this in the same check.
//
// Comment lines are ignored, so prose that names these patterns is fine.

import { readFileSync } from "node:fs";

const SHA_PIN = /@[0-9a-f]{40}$/;

const codeLines = (text) =>
  text.split("\n").map((line, i) => ({ line, n: i + 1 })).filter(({ line }) => !/^\s*#/.test(line));

export function auditWorkflow(file, text) {
  const problems = [];
  const lines = codeLines(text);
  if (!lines.some(({ line }) => /^permissions:/.test(line))) {
    problems.push(`${file}: no top-level permissions block, so the token gets the repository default`);
  }
  for (const { line, n } of lines) {
    const code = line.replace(/\s#.*$/, "");
    if (/\bwrite-all\b/.test(code)) problems.push(`${file}:${n}: write-all grants every scope, name the ones the job needs`);
    if (/\bpull_request_target\b/.test(code)) problems.push(`${file}:${n}: pull_request_target runs PR code with a write token and secrets`);
    const m = code.match(/^\s*(?:-\s*)?uses:\s*(\S+)/);
    if (m && !m[1].startsWith("./") && !m[1].startsWith("docker://") && !SHA_PIN.test(m[1])) {
      problems.push(`${file}:${n}: ${m[1]} is not pinned to a full commit SHA`);
    }
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = process.argv.slice(2).filter((f) => /\.ya?ml$/.test(f));
  if (files.length === 0) {
    console.log("WORKFLOW PERMISSIONS PASS  no workflow files changed");
    process.exit(0);
  }
  const problems = files.flatMap((f) => auditWorkflow(f, readFileSync(f, "utf8")));
  if (problems.length) {
    for (const p of problems) console.error(`WORKFLOW PERMISSIONS FAIL  ${p}`);
    process.exit(1);
  }
  console.log(`WORKFLOW PERMISSIONS PASS  ${files.length} changed workflow(s): explicit permissions, no write-all, no pull_request_target, every action SHA-pinned`);
}
