#!/bin/sh
# Runs a command where the captures cannot reach, or show, anything of this
# machine's: the made-up network and host name of ../fake-network.sh, plus a
# mount namespace in which
#   - /mnt is the sample library, so the paths on screen stay plain,
#   - your own Meguri profile is hidden behind an empty tmpfs, and
#   - HOME and the XDG directories are throwaway ones.
# The windows open in Xvfb, never on the desktop. Needs unprivileged user
# namespaces (no sudo) and an existing /mnt.
#
#   tools/demo-capture/overview/isolate.sh node tools/demo-capture/overview/record-library.mjs
set -eu
here=$(cd "$(dirname "$0")" && pwd)
work=${OVERVIEW_WORK:-$here/.work}
mkdir -p "$work/mnt" "$work/home"
OVERVIEW_WORK=$(cd "$work" && pwd)
REAL_CONFIG=${XDG_CONFIG_HOME:-$HOME/.config}
PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}
export OVERVIEW_WORK REAL_CONFIG PLAYWRIGHT_BROWSERS_PATH
exec "$here/../fake-network.sh" unshare --mount sh -c '
  set -eu
  mount --bind "$OVERVIEW_WORK/mnt" /mnt
  for dir in "$REAL_CONFIG/meguri" "$REAL_CONFIG/Meguri"; do
    if [ -d "$dir" ]; then mount -t tmpfs none "$dir"; fi
  done
  export HOME="$OVERVIEW_WORK/home"
  export XDG_CONFIG_HOME="$HOME/.config" XDG_CACHE_HOME="$HOME/.cache"
  export XDG_DATA_HOME="$HOME/.local/share"
  export MEGURI_FORCE_X11=1 XDG_SESSION_TYPE=x11 OVERVIEW_ISOLATED=1
  unset WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS
  exec xvfb-run -a -s "-screen 0 3200x2000x24" "$@"
' sh "$@"
