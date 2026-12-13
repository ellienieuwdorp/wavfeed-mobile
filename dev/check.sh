#!/usr/bin/env bash
# The one check for wavfeed's projects and the one map of the paths each reads. `dev/check.sh <project>...` runs each
# project's typecheck, lint and tests; `--changed` picks the projects the working tree touches against origin/main;
# `--ci` installs from the lockfiles first and adds the slow steps CI runs; `--affected <base>` prints
# `<project>=true|false` for CI's changes job. Bash 3.2 safe, for macOS's /bin/bash.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

PROJECTS="mobile"
project=""
step=""

pattern() {
  case "$1" in
    mobile) echo '^mobile/' ;;
  esac
}
# A change to how the checks run runs every project.
EVERY='^(\.github/workflows/ci\.yml|dev/check\.sh|dev/migrations\.mjs|\.oxlintrc\.json|dev/lint/.*)$'

# Whether the checkout holds a project's folder.
present() {
  [ -d "$1" ]
}

# Route removed projects too. A missing directory must not turn a deletion into a green CI skip.
touched() {
  local files code p
  files="$(cat)"
  code="$(grep -vE '\.md$' <<< "$files" || true)"
  for p in $PROJECTS; do
    if [ "$files" = ALL ] || grep -qE "$EVERY" <<< "$files"; then
      echo "$p"
    elif grep -qE "$(pattern "$p")" <<< "$code"; then
      echo "$p"
    fi
  done
}

# The working tree, committed or not, against where it left origin/main.
working_tree() {
  local base
  if ! base="$(git merge-base origin/main HEAD 2> /dev/null)"; then
    echo "No origin/main to compare with: checking every project." >&2
    echo ALL
    return
  fi
  git diff --name-only --no-renames "$base"
  git ls-files --others --exclude-standard
}

# Names the step a failing run stopped at.
failed() {
  [ "$1" != 0 ] && [ -n "$step" ] || return 0
  printf '\ndev/check.sh: %s failed at: %s\n' "$project" "$step" >&2
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::error title=$project::failed at: $step"; fi
}
trap 'failed $?' EXIT

# Runs a command in a project's directory under a header naming both.
run() {
  local dir="$1"
  shift
  step="$*"
  printf '\n== %s: %s\n' "$dir" "$step"
  (cd "$dir" && "$@")
}

# The network steps retry, so a slow registry cannot fail a run that changed nothing.
retry() {
  local dir="$1" n
  shift
  for n in 1 2 3; do
    if run "$dir" "$@"; then return 0; fi
    [ "$n" = 3 ] || { echo "Try $n failed; again in $((n * 10)) s." >&2; sleep $((n * 10)); }
  done
  return 1
}

install() {
  run "$1" npm ci --no-audit --no-fund
}

# oxlint reads the root .oxlintrc.json type-aware and knip the project's knip.jsonc, then comments.mjs and budgets.mjs
# hold the comment and size rules, all from dev/lint/'s pinned install. The install, the checkers' own tests
# run once per invocation.
linters=0
lint() {
  if [ "$linters" = 0 ]; then
    if [ "$ci" = 1 ] || [ ! -d dev/lint/node_modules ]; then run dev/lint npm ci --no-audit --no-fund; fi
    run . node --test 'dev/lint/*.test.mjs'
  fi
  linters=1
  export OXLINT_TSGOLINT_PATH="$root/dev/lint/node_modules/.bin/tsgolint"
  run . dev/lint/node_modules/.bin/oxlint "$1"
  run "$1" ../dev/lint/node_modules/.bin/knip
  run . node dev/lint/comments.mjs "$1"
  run . node dev/lint/budgets.mjs "$1"
}

# CI has a full checkout without credentials. Compare against main on a pull request and its previous tip on push.
migrations() {
  local base=origin/main
  step="migration base"
  if [ -n "${GITHUB_ACTIONS:-}" ]; then
    base="${MIGRATION_BASE:?CI must provide the migration base}"
  else
    git fetch --quiet origin main
  fi
  step="migrations against $base"
  printf '\n== %s: %s\n' "$1" "$step"
  git rev-parse --verify --quiet "$base^{commit}" > /dev/null || { echo "Missing migration base: $base" >&2; return 1; }
  node dev/migrations.mjs "$1" "$base"
}

check_mobile() {
  if [ "$ci" = 1 ]; then migrations mobile; fi
  if [ "$ci" = 1 ] || [ ! -d mobile/node_modules ]; then install mobile; fi
  if [ "$ci" = 0 ]; then
    verify_mobile
    return
  fi
  # Both branches share the locked install. Wait for both, even if the first fails, so neither failure is lost.
  local verify bundle result=0
  step="mobile checks and export"
  (trap 'failed $?' EXIT; verify_mobile) &
  verify=$!
  (trap 'failed $?' EXIT; export_mobile) &
  bundle=$!
  wait "$verify" || result=$?
  wait "$bundle" || result=$?
  step=""
  return "$result"
}

verify_mobile() {
  run mobile npx tsc --noEmit
  lint mobile
  run mobile npm test
  [ "$ci" = 1 ] || return 0
  # Warns when a distribution's newest tagged build carries another runtime fingerprint; the release tags it reads
  # need CI's full checkout.
  run mobile node scripts/fingerprint.mjs check --ci
  # Offline, both read the installed expo's own module list: online they ask for Expo's newest patches, which move the
  # native fingerprint. The doctor is pinned and moves with the SDK.
  retry mobile env EXPO_OFFLINE=1 npx expo install --check
  retry mobile env EXPO_OFFLINE=1 npx --yes expo-doctor@1.21.9
}

export_mobile() {
  # Metro bundles what tsc and node --test never do: a native-only import, an asset path, a platform file.
  run mobile npx expo export --platform ios --platform android --output-dir dist
  # The sample rig stays out of a release bundle. The first grep fails when the sentinel leaves dev/sample.ts and the
  # ls when a bundle is missing, so the last grep never passes for want of something to search.
  step="no sample rig in the release bundles"
  local sentinel='pick from an empty list'
  grep -q "$sentinel" mobile/src/dev/sample.ts
  ls mobile/dist/_expo/static/js/ios/*.hbc mobile/dist/_expo/static/js/android/*.hbc > /dev/null
  if grep -r -a -F "$sentinel" mobile/dist/_expo > /dev/null; then
    echo "dev/sample.ts is in a release bundle; import it behind a literal __DEV__" >&2
    return 1
  else
    # grep exits 1 on no match. A read error must still fail the check.
    [ "$?" = 1 ]
  fi
}

usage() {
  echo "usage: dev/check.sh [--ci] (--changed | <project>...) | --affected <base>; projects: $PROJECTS" >&2
  exit 64
}

ci=0
changed=0
selected=""
while [ $# -gt 0 ]; do
  case "$1" in
    --ci) ci=1 ;;
    --changed) changed=1 ;;
    --affected)
      [ $# -ge 2 ] || usage
      if files="$(git diff --name-only --no-renames "$2" HEAD 2> /dev/null)"; then
        printf 'Changed since %s:\n%s\n' "$2" "$files" >&2
      else
        echo "Cannot diff against $2: running every job." >&2
        files=ALL
      fi
      hit="$(touched <<< "$files")"
      for p in $PROJECTS; do
        if grep -qx "$p" <<< "$hit"; then echo "$p=true"; else echo "$p=false"; fi
      done
      exit 0
      ;;
    mobile) selected="$selected $1" ;;
    *) usage ;;
  esac
  shift
done

if [ "$changed" = 1 ]; then
  [ -z "$selected" ] || usage
  selected="$(working_tree | touched)"
  if [ -z "$selected" ]; then
    echo "Nothing to check: the change touches no project."
    exit 0
  fi
fi
[ -n "$selected" ] || usage

passed=""
for project in $selected; do
  if ! present "$project"; then
    if [ "$ci" = 1 ]; then
      step="required project missing from checkout"
      exit 1
    fi
    echo "dev/check.sh: this checkout has no $project; skipping it."
    continue
  fi
  case "$project" in
    mobile) check_mobile ;;
  esac
  passed="$passed $project"
done
printf '\nPassed:%s\n' "$passed"
