#!/usr/bin/env node
// Should this pull request merge itself? (autopilot-merge.yml)
//
// A pure function with no network, so it can be tested. The workflow gathers
// the facts and this file decides. The answer at every ambiguity is no.
//
// Merges a PR only when ALL of these hold:
//   - it is open, not a draft, from a branch in this repository (not a fork),
//     and its head is still the commit the checks ran on
//   - no blocking label (do-not-merge, wip, hold)
//   - it touches nothing under .github/ (workflows, this file, the review
//     tooling, CODEOWNERS), a root CODEOWNERS, or a scanner ignore file:
//     a PR that edits the machinery could switch off the check reviewing it
//   - every required check (.github/autopilot/config.json) reported and passed,
//     none reported skipped, and no other check failed
// Anything else holds for a human.

import { randomUUID } from "node:crypto";

const FAILED = new Set(["failure", "cancelled", "timed_out", "action_required", "stale"]);
const PASSED = new Set(["success", "neutral", "skipped"]);
export const BLOCKING_LABELS = new Set(["do-not-merge", "wip", "hold"]);
const SENSITIVE_PREFIXES = [".github/"];
const SENSITIVE_FILES = new Set(["CODEOWNERS", "docs/CODEOWNERS", ".semgrepignore", ".gitleaks.toml", ".gitleaksignore"]);

export function touchesMachinery(files) {
  return files.filter((f) => SENSITIVE_PREFIXES.some((p) => f.startsWith(p)) || SENSITIVE_FILES.has(f));
}

export function decide({ pr, checks, required, changedFiles, enabled = true, repo, sha }) {
  if (!enabled) return { merge: false, reason: "auto-merge is switched off for this repository" };
  if (!Array.isArray(required) || required.length === 0) return { merge: false, reason: "no required checks configured, so nothing proves this PR is safe" };
  if (!pr) return { merge: false, reason: "no open pull request for this commit" };
  if (pr.state !== "open") return { merge: false, reason: `the pull request is ${pr.state}` };
  const headRepo = pr.head && pr.head.repo && pr.head.repo.full_name;
  if (!repo || !headRepo) return { merge: false, reason: "cannot tell which repository the branch lives in" };
  if (headRepo !== repo) return { merge: false, reason: `the branch lives in a fork (${safe(headRepo)})` };
  const headSha = pr.head && pr.head.sha;
  if (!sha || !headSha) return { merge: false, reason: "cannot tell whether the branch still matches the checked commit" };
  if (headSha !== sha) return { merge: false, reason: `the branch moved since checks ran (now ${safe(headSha)})` };
  if (pr.draft) return { merge: false, reason: "the pull request is a draft" };
  const labels = (pr.labels || []).map((l) => (typeof l === "string" ? l : l && l.name)).filter(Boolean);
  const blocking = labels.find((l) => BLOCKING_LABELS.has(String(l).toLowerCase()));
  if (blocking) return { merge: false, reason: `blocked by the "${safe(blocking)}" label` };
  if (!Array.isArray(changedFiles) || changedFiles.length === 0) return { merge: false, reason: "could not list the changed files" };
  const machinery = touchesMachinery(changedFiles);
  if (machinery.length) return { merge: false, reason: `touches the merge or review machinery (${safe(machinery[0])}), so a human confirms it` };
  if (pr.mergeable_state === "dirty" || pr.mergeable === false) return { merge: false, reason: "the branch has conflicts or is not mergeable" };
  const list = checks || [];
  if (list.length === 0) return { merge: false, reason: "no checks reported, which is indistinguishable from passing" };
  const pending = list.filter((c) => c.status !== "completed");
  if (pending.length) return { merge: false, reason: `${pending.length} check(s) still running: ${names(pending)}` };
  const failed = list.filter((c) => FAILED.has(c.conclusion));
  if (failed.length) return { merge: false, reason: `${failed.length} check(s) failed: ${names(failed)}` };
  const unknown = list.filter((c) => !PASSED.has(c.conclusion));
  if (unknown.length) return { merge: false, reason: `unrecognised conclusion: ${names(unknown)}` };
  const byName = new Map(list.map((c) => [c.name, c.conclusion]));
  const missing = required.filter((r) => !byName.has(r));
  if (missing.length) return { merge: false, reason: `required check(s) never reported: ${missing.map(safe).join(", ")}` };
  const skipped = required.filter((r) => byName.get(r) === "skipped");
  if (skipped.length) return { merge: false, reason: `required check(s) skipped instead of running: ${skipped.map(safe).join(", ")}` };
  return { merge: true, reason: `all ${list.length} checks green, ${required.length} required present` };
}

// Check names and labels can come from a PR. Keep reasons to a safe charset.
const safe = (s) => String(s).replace(/[^A-Za-z0-9 ._/-]/g, "?").slice(0, 80);
const names = (cs) => cs.slice(0, 6).map((c) => safe(c.name)).join(", ");

export function formatGithubOutput(d, { delim = `EOF_${randomUUID()}` } = {}) {
  const reason = d.reason.replace(/[\r\n\u2028\u2029]+/g, " ");
  if (reason.includes(delim)) throw new Error("reason collided with its delimiter");
  return `merge=${d.merge === true}\nreason<<${delim}\n${reason}\n${delim}\n`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { readFileSync, appendFileSync } = await import("node:fs");
  let d;
  try {
    d = decide(JSON.parse(readFileSync(0, "utf8")));
  } catch (err) {
    d = { merge: false, reason: `could not parse the facts: ${err.message}` };
  }
  console.log(d.merge ? `MERGE  ${d.reason}` : `HOLD  ${d.reason}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, formatGithubOutput(d));
  process.exit(d.merge ? 0 : 1);
}
