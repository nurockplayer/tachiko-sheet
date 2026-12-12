#!/usr/bin/env bash
set -euo pipefail
fail() { echo "installer-smoke macos: $*" >&2; exit 1; }

run_bounded() {
  python3 - "$@" <<'PY'
import os
import signal
import subprocess
import sys

seconds, *command = sys.argv[1:]
child = subprocess.Popen(command, start_new_session=True)
try:
    status = child.wait(timeout=float(seconds))
except subprocess.TimeoutExpired:
    print(f"installer-smoke macos: timed out after {seconds}s running {command!r}", file=sys.stderr)
    try:
        os.killpg(child.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass  # The command exited as the deadline expired.
    sys.exit(124)
sys.exit(status if status >= 0 else 128 - status)
PY
}

capture_diagnostics() {
  mkdir -p "$diagnostics"
  run_bounded 5 ps -axo pid,ppid,stat,etime,comm > "$diagnostics/processes.txt" || true
  {
    for log in "$work"/journey/*.close.log "$work"/journey/*.stderr.log; do
      [[ -f "$log" ]] || continue
      printf '\n--- %s ---\n' "$(basename "$log")"
      run_bounded 5 tail -n 60 "$log" || true
    done
  } > "$diagnostics/app-log-tail.txt"

  local window=""
  local capture=(screencapture -x)
  if [[ -x "$work/window" ]]; then
    window=$(run_bounded 5 "$work/window" "${pid:-$app}") || window=""
  fi
  if [[ -n "$window" ]]; then capture+=("-l$window"); fi
  if ! run_bounded 8 "${capture[@]}" "$diagnostics/screen.png"; then
    echo 'installer-smoke macos: could not capture the screen on failure' >&2
    if [[ -s "$work/journey/last-screen.png" ]]; then
      run_bounded 5 cp "$work/journey/last-screen.png" "$diagnostics/last-screen.png" || true
    fi
  fi
  echo "installer-smoke macos: diagnostics in $diagnostics" >&2
}

work=$(mktemp -d)
mount="$work/mount"
diagnostics="$PWD/installer-smoke-diagnostics"
app=""
pid=""
mounted=0
cleanup() {
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then kill -KILL "$pid" 2>/dev/null || true; fi
  if [[ "$mounted" == 1 ]]; then run_bounded 10 hdiutil detach "$mount" >/dev/null || true; fi
  run_bounded 10 rm -rf "$work"
}
trap 'if (( $? != 0 )); then capture_diagnostics || true; fi; cleanup' EXIT
mkdir -p "$mount" "$work/Applications" "$work/journey"
run_bounded 45 hdiutil attach -nobrowse -readonly -mountpoint "$mount" "$1" >/dev/null
mounted=1
apps=("$mount"/*.app)
[[ ${#apps[@]} -eq 1 && -d "${apps[0]}" ]] || fail 'expected one app in DMG'
run_bounded 45 ditto "${apps[0]}" "$work/Applications/$(basename "${apps[0]}")"
run_bounded 30 hdiutil detach "$mount" >/dev/null
mounted=0
app="$work/Applications/$(basename "${apps[0]}")"
run_bounded 30 codesign --verify --deep --verbose=2 "$app" || fail 'codesign verification failed'
run_bounded 10 python3 -c 'import plistlib,sys; d=plistlib.load(open(sys.argv[1], "rb")); sys.exit(0 if any("ro" in x.get("CFBundleTypeExtensions", []) for x in d.get("CFBundleDocumentTypes", [])) else 1)' "$app/Contents/Info.plist" || fail 'Info.plist does not register the ro extension'
exe=$(run_bounded 10 /usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist")
# CoreGraphics lists on-screen windows without Accessibility permission. Match the
# launched PID, a normal window layer and nonempty bounds; liveness is insufficient.
cat > "$work/window.swift" <<'SWIFT'
import AppKit
import CoreGraphics
let target = CommandLine.arguments[1]
let pid = Int(target)
let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
let visible = windows.first { window in
    guard let owner = window[kCGWindowOwnerPID as String] as? Int,
          (window[kCGWindowLayer as String] as? Int) == 0,
          let alpha = window[kCGWindowAlpha as String] as? Double, alpha > 0,
          let bounds = window[kCGWindowBounds as String] as? [String: Any],
          let width = bounds["Width"] as? Double,
          let height = bounds["Height"] as? Double else { return false }
    guard width > 0 && height > 0 else { return false }
    if let pid = pid { return owner == pid }
    let bundle = NSRunningApplication(processIdentifier: pid_t(owner))?.bundleURL
    return bundle?.resolvingSymlinksInPath() == URL(fileURLWithPath: target).resolvingSymlinksInPath()
}
guard let id = visible?[kCGWindowNumber as String] else { exit(1) }
print(id)
SWIFT
run_bounded 60 swiftc "$work/window.swift" -o "$work/window"
TACHIKO_CLOSE_DIAGNOSTICS="$work/journey/launch.close.log" "$app/Contents/MacOS/$exe" & pid=$!
found=0
deadline=$((SECONDS + 60))
while (( SECONDS < deadline )); do
  kill -0 "$pid" 2>/dev/null || fail 'process exited before window'
  if run_bounded 5 "$work/window" "$pid" >/dev/null; then
    found=1; break
  elif [[ "$?" != 1 ]]; then
    fail 'window probe failed'
  fi
  sleep 1
done
[[ "$found" == 1 ]] || fail 'no window within 60 seconds'
sleep 10
kill -0 "$pid" 2>/dev/null || fail 'process exited during 10-second hold'
kill -TERM "$pid"
for ((i=0; i<15; i++)); do
  if ! kill -0 "$pid" 2>/dev/null; then wait "$pid" || true; pid=""; break; fi
  sleep 1
done
[[ -z "$pid" ]] || fail 'process did not exit within 15 seconds'
run_bounded 180 python "$(dirname "$0")/journey.py" "$app" "$work/journey"
echo 'installer-smoke macos: PASS'
