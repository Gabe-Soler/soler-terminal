#!/usr/bin/env bash
# Build Soler (Release) and install it as /Applications/Soler.app for personal use.
#
# The installed app is named Soler, signed locally (ad hoc), and forces these
# cmux policies through its Info.plist (see ManagedDevicePolicy.bundleForcedPolicies):
#   DisableTelemetry      no Sentry crash reports or PostHog analytics
#   DisableAutoUpdate     never offers to replace Soler with official cmux
#   DisableCloud          hides cmux Cloud machines and the Cloud VPN
#   DisableRemoteControl  no iOS companion pairing
#
# It only ever touches the Soler bundle (com.cmuxterm.app.debug.gmux); a
# regular cmux install is never quit or overwritten.
#
# Run it from Terminal.app, not a Soler terminal: installing quits Soler.
#
# Usage: ./scripts/soler-install.sh [--no-open] [--skip-build]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUNDLE_ID="com.cmuxterm.app.debug.gmux"
DEST="/Applications/Soler.app"
# The app was called GMUX before it was renamed. It keeps the same bundle ID,
# so settings and sessions carry over; its old copy is replaced on install.
OLD_DEST="/Applications/GMUX.app"
BUILT="$HOME/Library/Developer/Xcode/DerivedData/cmux-gmux/Build/Products/Release/cmux.app"
ZIG_DIR="${SOLER_ZIG_DIR:-${GMUX_ZIG_DIR:-$HOME/.local/zig/zig-aarch64-macos-0.16.0}}"
POLICIES=(DisableTelemetry DisableAutoUpdate DisableCloud DisableRemoteControl)

OPEN_APP=1
BUILD=1
for arg in "$@"; do
  case "$arg" in
    --no-open) OPEN_APP=0 ;;
    --skip-build) BUILD=0 ;;
    -h|--help) sed -n 2,17p "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "error: unknown option $arg" >&2; exit 1 ;;
  esac
done

if [[ "$BUILD" -eq 1 ]]; then
  echo "==> Building Soler (Release); this takes several minutes"
  export PATH="$ZIG_DIR:$HOME/.cargo/bin:$PATH"
  export CMUX_ZIG="$ZIG_DIR/zig"
  export CMUX_GHOSTTYKIT_PREPROVISIONED=1
  export CMUX_DEV_BACKEND_MODE=local
  export CMUX_WIREGUARD_GO_REQUIRE=0
  # cmux deletes old published builds of its Cloud client, which Soler has
  # switched off. Bundle the nearest older one that is still available.
  export CMUX_TUI_CLIENT_MAX_FALLBACK=20
  (cd "$ROOT" && ./scripts/reload.sh --tag gmux --release --build-only --no-global-cli-links)
fi

[[ -d "$BUILT" ]] || { echo "error: no build found at $BUILT" >&2; exit 1; }
built_id="$(/usr/libexec/PlistBuddy -c "Print :CFBundleIdentifier" "$BUILT/Contents/Info.plist")"
if [[ "$built_id" != "$BUNDLE_ID" ]]; then
  echo "error: build has bundle ID $built_id, expected $BUNDLE_ID; refusing to install" >&2
  exit 1
fi
if [[ -d "$DEST" ]]; then
  dest_id="$(/usr/libexec/PlistBuddy -c "Print :CFBundleIdentifier" "$DEST/Contents/Info.plist" 2>/dev/null || true)"
  if [[ "$dest_id" != "$BUNDLE_ID" ]]; then
    echo "error: $DEST is not Soler (bundle ID '$dest_id'); refusing to replace it" >&2
    exit 1
  fi
fi

is_running() {
  pgrep -f "$DEST/Contents/MacOS/" >/dev/null 2>&1 || pgrep -f "$OLD_DEST/Contents/MacOS/" >/dev/null 2>&1
}
if is_running; then
  if [[ "${__CFBundleIdentifier:-}" == "$BUNDLE_ID" || "${CMUX_BUNDLE_ID:-}" == "$BUNDLE_ID" ]]; then
    echo "error: this terminal is inside Soler, and installing quits Soler. Run this from Terminal.app instead." >&2
    exit 1
  fi
  echo "==> Quitting the running Soler"
  osascript -e "tell application id \"$BUNDLE_ID\" to quit" >/dev/null 2>&1 || true
  for _ in $(seq 1 50); do
    is_running || break
    /bin/sleep 0.2
  done
  if is_running; then
    echo "error: Soler is still running; quit it and run again" >&2
    exit 1
  fi
fi

echo "==> Installing $DEST"
staging="$(mktemp -d "${TMPDIR:-/tmp}/soler-install.XXXXXX")"
trap 'rm -rf "$staging"' EXIT
cp -R "$BUILT" "$staging/Soler.app"
plist="$staging/Soler.app/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleName Soler" -c "Set :CFBundleDisplayName Soler" "$plist"
/usr/libexec/PlistBuddy -c "Delete :SolerForcedPolicies" "$plist" >/dev/null 2>&1 || true
/usr/libexec/PlistBuddy -c "Add :SolerForcedPolicies dict" "$plist"
for key in "${POLICIES[@]}"; do
  /usr/libexec/PlistBuddy -c "Add :SolerForcedPolicies:$key bool true" "$plist"
done
codesign --force --sign - --preserve-metadata=entitlements,requirements,flags,runtime "$staging/Soler.app" 2>/dev/null
codesign --verify --deep --strict "$staging/Soler.app"

rm -rf "$DEST"
mv "$staging/Soler.app" "$DEST"
if [[ -d "$OLD_DEST" ]]; then
  old_id="$(/usr/libexec/PlistBuddy -c "Print :CFBundleIdentifier" "$OLD_DEST/Contents/Info.plist" 2>/dev/null || true)"
  if [[ "$old_id" == "$BUNDLE_ID" ]]; then
    rm -rf "$OLD_DEST"
    echo "==> Removed the old copy at $OLD_DEST"
  fi
fi
echo "==> Installed $DEST (policies: ${POLICIES[*]})"

if [[ "$OPEN_APP" -eq 1 ]]; then
  open "$DEST"
fi
