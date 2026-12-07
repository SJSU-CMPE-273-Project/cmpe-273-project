#!/usr/bin/env bash
# Open the private operator console on this laptop: http://localhost:3001
# Tunnels over SSH to the server and port-forwards the cluster-only Service.
# Sign in with the operator token (on the server:
#   sudo k3s kubectl -n relayguard get secret relayguard-secrets \
#     -o jsonpath='{.data.operator-token}' | base64 -d; echo
# ). Ctrl-C closes it.
set -euo pipefail
KEY="${KEY:-$HOME/.ssh/relayguard-273.pem}"
HOST="${HOST:-ubuntu@77.113.109.110}"
PORT="${PORT:-3001}"
echo "Operator console: http://localhost:${PORT}  (Ctrl-C to close)"
# A tunnel that dropped (Mac slept, Wi-Fi changed) can leave its port-forward running
# on the server and holding the port ("unable to listen"). Free it first.
exec ssh -i "$KEY" -t -L "${PORT}:127.0.0.1:${PORT}" "$HOST" \
  "sudo fuser -k -n tcp ${PORT} >/dev/null 2>&1 && sleep 1; sudo k3s kubectl -n relayguard port-forward --address 127.0.0.1 svc/ops-console-operator ${PORT}:3000"
