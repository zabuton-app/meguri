#!/bin/sh
# Runs a command in a network namespace of its own with made-up interfaces: a
# home network (eth0, 192.168.1.20) and a Tailscale address (tailscale0,
# 100.101.102.103). Remote access listens only there, and a browser started
# inside reaches it, so captures show no real address, Docker bridge or
# tailnet name. Needs unprivileged user namespaces (no sudo).
#
#   tools/demo-capture/fake-network.sh xvfb-run -a -s "-screen 0 1920x1200x24" \
#     node tools/demo-capture/record-remote.mjs
set -eu
exec unshare --map-root-user --net sh -c '
  set -eu
  ip link set lo up
  ip link add eth0 type dummy
  ip addr add 192.168.1.20/24 dev eth0
  ip link set eth0 up
  ip link add tailscale0 type dummy
  ip addr add 100.101.102.103/32 dev tailscale0
  ip link set tailscale0 up
  exec "$@"
' sh "$@"
