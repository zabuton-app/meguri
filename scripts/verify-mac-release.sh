#!/usr/bin/env bash
# Checks the app inside a signed macOS dmg the way a user's Mac would, then
# starts it: verify-mac-release.sh <dmg>
#
# electron-builder only warns when it skips the notarization, and the hardened
# runtime that notarization requires can stop an app from loading its native
# module or running its bundled ffmpeg. Neither shows in a successful build.
set -euo pipefail

dmg=$1
work=$(mktemp -d)
pid=
cleanup() {
  [ -z "$pid" ] || kill "$pid" 2>/dev/null || true
  hdiutil detach "$work/dmg" -quiet 2>/dev/null || true
}
trap cleanup EXIT

mkdir "$work/dmg" "$work/media" "$work/profile"
hdiutil attach "$dmg" -nobrowse -readonly -mountpoint "$work/dmg" -quiet
ditto "$work/dmg/Meguri.app" "$work/Meguri.app"
app=$work/Meguri.app

codesign --verify --deep --strict --verbose=2 "$app"
xcrun stapler validate "$app"
# "accepted" alone is not enough: it is also the answer when Gatekeeper is off.
assessment=$(spctl --assess --type execute --verbose=4 "$app" 2>&1) || true
echo "$assessment"
grep -q "source=Notarized Developer ID" <<<"$assessment"

# A thumbnail of a video needs both better-sqlite3 and the bundled ffmpeg.
"$app/Contents/Resources/app.asar.unpacked/node_modules/@zabuton-app/ffmpeg-binaries/bin/ffmpeg" \
  -v error -f lavfi -i testsrc=duration=3:size=320x240:rate=10 "$work/media/video.mp4"
echo '{"update":{"autoCheck":false}}' >"$work/profile/config.json"
MEGURI_ROOT="$work/media" "$app/Contents/MacOS/Meguri" \
  --user-data-dir="$work/profile" >"$work/app.log" 2>&1 &
pid=$!
for _ in $(seq 60); do
  if find "$work/profile/roots" -path '*/thumbs/*' -type f -size +0 2>/dev/null |
    grep -q .; then
    echo "The app started and made a thumbnail."
    exit 0
  fi
  kill -0 "$pid" 2>/dev/null || break
  sleep 1
done
echo "The app exited or made no thumbnail within 60 seconds:" >&2
cat "$work/app.log" >&2
exit 1
