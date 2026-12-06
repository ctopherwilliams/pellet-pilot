#!/usr/bin/env node
// Turns a Semgrep JSON report into annotations. Any finding blocks; a missing
// report or a scan error blocks too, so a broken scan never reads as clean.
import { readFileSync } from "node:fs";
let r;
try {
  r = JSON.parse(readFileSync(process.argv[2], "utf8"));
} catch (e) {
  console.log(`::error::semgrep produced no readable report: ${e.message}`);
  process.exit(1);
}
const fatal = (r.errors || []).filter((e) => e.level === "error");
if (fatal.length) {
  console.log("::error::semgrep reported scan errors");
  console.log(JSON.stringify(fatal).slice(0, 2000));
  process.exit(1);
}
const found = r.results || [];
for (const f of found) {
  const msg = String(f.extra.message).replace(/\s+/g, " ").slice(0, 300);
  console.log(`::error file=${f.path},line=${f.start.line}::${f.extra.severity} ${f.check_id.split(".").pop()}: ${msg}`);
}
console.log(`semgrep: ${found.length} new finding(s) introduced`);
process.exit(found.length ? 1 : 0);
