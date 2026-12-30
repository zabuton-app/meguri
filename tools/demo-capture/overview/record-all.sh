#!/bin/sh
# Prepares the profile and records every scene of the overview video.
set -eu
here=$(cd "$(dirname "$0")" && pwd)

"$here/isolate.sh" node "$here/prepare-profile.mjs"
for scene in library discovery devices themes; do
  "$here/isolate.sh" node "$here/record-$scene.mjs"
done
