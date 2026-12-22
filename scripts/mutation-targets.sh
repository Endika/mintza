#!/usr/bin/env bash
# Comma-separated logic files a PR must leave without surviving mutants: every changed
# source file plus the source each changed test is named after, or every source it imports
# when none shares its name. The entry point and bootstrap, the
# pages and components that build DOM, the router, the browser adapters (recorder, wake
# lock), interfaces, the translation table and constants stay out.
set -euo pipefail
base="$1"

resolve() {
  local p="$1"
  for c in "$p" "$p.ts" "$p/index.ts"; do [ -f "$c" ] && { echo "$c"; return; }; done
}

# ConfigStore.wakeLock.test.ts is named after ConfigStore.ts.
own_source() {
  local name sources
  name="$(basename "$1")"
  sources="$(cat)"
  grep -E "(^|/)${name%%.*}\.ts$" <<<"$sources" || echo "$sources"
}

# A deleted test counts too, through the imports it had on the base branch.
# A moved test does not: relocating it changes nothing about what it kills.
git diff --name-only --find-renames --diff-filter=AMD "$base"...HEAD -- src tests |
  while read -r f; do
    case "$f" in
      tests/*.test.ts)
        { [ -f "$f" ] && cat "$f" || git show "$base:$f"; } |
          grep -oE "from '[^']+'" | sed -E "s/from '(.*)'/\1/" |
          while read -r spec; do
            case "$spec" in
              .*) resolve "$(realpath -m --relative-to=. "$(dirname "$f")/$spec")" ;;
            esac
          done |
          own_source "$f"
        ;;
      *) [ -f "$f" ] && echo "$f" ;;
    esac
  done |
  grep -E '^src/.*\.ts$' |
  grep -vE '\.d\.ts$|^src/(main|App)\.ts$|^src/bootstrap/|/ports/|^src/presentation/(pages|router)/|^src/presentation/components/(AppShell|AudioLevelMeter|CostCounter|Disclosure|ExportMenu|MindMapView|StatisticsPanel|TemperatureGauge|UpdateBanner|icons)\.ts$|^src/presentation/i18n/(translations|applyDocumentLanguage|index)\.ts$|^src/presentation/lifecycle/registerServiceWorker\.ts$|^src/presentation/util/(download|pickTextFile|badge)\.ts$|^src/presentation/styles/|^src/shared/constants/|^src/infrastructure/(audio/MediaRecorderAdapter|system/WakeLockAdapter|export/PdfExporter)\.ts$' |
  sort -u | paste -sd, -
