#!/usr/bin/env bash
# Lint and syntax checks for the files a PR changes, picked by extension.
# Every check runs; the step fails if any of them failed.
set -uo pipefail
list="$RUNNER_TEMP/changed.txt"
rc=0
pick() { grep -E "$1" "$list" | while IFS= read -r f; do [ -f "$f" ] && printf '%s\0' "$f"; done; }
run() { local label="$1"; shift; echo "::group::$label"; if "$@"; then echo "ok"; else echo "::error::$label failed"; rc=1; fi; echo "::endgroup::"; }
has() { [ -n "$(pick "$1" | head -c1)" ]; }

if git diff "$BASE" HEAD -U0 | grep -nE '^\+(<{7}|>{7}|={7})( |$)'; then
  echo "::error::merge conflict markers were added"; rc=1
fi
if has '\.(mjs|cjs|js)$'; then run "JavaScript syntax" bash -c 'xargs -0 -n1 node --check' < <(pick '\.(mjs|cjs|js)$'); fi
if has '\.py$'; then
  run "Python syntax" bash -c 'xargs -0 python3 -m py_compile' < <(pick '\.py$')
  # ruff, critical rules only: syntax errors, undefined names, bad comparisons.
  run "ruff (E9,F63,F7,F82)" bash -c 'xargs -0 pipx run --quiet ruff==0.17.6 check --no-cache --select E9,F63,F7,F82 --output-format github' < <(pick '\.py$')
fi
if has '\.(sh|bash)$'; then run "shellcheck (errors)" bash -c 'xargs -0 shellcheck -S error' < <(pick '\.(sh|bash)$'); fi
if has '\.(ps1|psm1)$'; then
  run "PowerShell parse" bash -c 'xargs -0 pwsh -NoProfile -Command "\$bad=0; foreach(\$f in \$args){ \$e=\$null; [void][System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path \$f), [ref]\$null, [ref]\$e); if(\$e){ \$bad=1; \$e | ForEach-Object { Write-Output \"\${f}: \$_\" } } }; exit \$bad"' < <(pick '\.(ps1|psm1)$')
fi
if has '\.json$'; then run "JSON parse" bash -c 'xargs -0 -n1 python3 -m json.tool > /dev/null' < <(pick '\.json$'); fi
if has '\.(ya?ml)$'; then run "YAML parse" bash -c 'xargs -0 ruby -ryaml -e "ARGV.each { |f| YAML.load_stream(File.read(f)) }"' < <(pick '\.(ya?ml)$'); fi
if has '\.tf$' && command -v terraform >/dev/null; then run "terraform fmt" bash -c 'xargs -0 terraform fmt -check -diff' < <(pick '\.tf$'); fi
exit "$rc"
