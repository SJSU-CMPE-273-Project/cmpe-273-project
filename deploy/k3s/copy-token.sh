#!/usr/bin/env bash
# Put the operator token on this Mac's clipboard without ever printing it.
#
#   deploy/k3s/copy-token.sh      # then Cmd+V into "Operator token" and click Connect
#
# Copy nothing else before you paste, or the clipboard is overwritten.
set -euo pipefail
KEY="${KEY:-$HOME/.ssh/relayguard-273.pem}"
HOST="${HOST:-ubuntu@77.113.109.110}"

token="$(ssh -i "$KEY" -o ConnectTimeout=10 "$HOST" \
  "sudo k3s kubectl -n relayguard get secret relayguard-secrets -o jsonpath='{.data.operator-token}' | base64 -d")"
if [ -z "$token" ]; then
  echo "Could not read the token (SSH blocked on this network? try the hotspot)." >&2
  exit 1
fi
printf '%s' "$token" | pbcopy
echo "Token copied (${#token} characters). Paste it with Cmd+V in Operator token, then click Connect."
unset token
