#!/usr/bin/env bash
# Temporary grader console: the operator console, opened already signed in from a
# private link, because the professor asked not to sign in. See grader/grader.yaml.
#
#   deploy/k3s/grader.sh on     # create the grader token (once), deploy, copy the link
#   deploy/k3s/grader.sh link   # copy the private link to this Mac's clipboard again
#   deploy/k3s/grader.sh off    # remove the grader console and its token (after grading)
#
# The link is copied to the clipboard and never printed. Send it to the professor
# privately (email), never in the README, a PR or a team channel.
# Run from the repository root.
set -euo pipefail
KEY="${KEY:-$HOME/.ssh/relayguard-273.pem}"
HOST="${HOST:-ubuntu@77.113.109.110}"
URL="https://grader.relayguard.duckdns.org"
NAME="${GRADER_NAME:-Professor}"
remote() { ssh -i "$KEY" -o ConnectTimeout=10 "$HOST" "$@"; }

copy_link() {
  local token
  token="$(remote "sudo k3s kubectl -n relayguard get secret relayguard-grader -o jsonpath='{.data.token}' | base64 -d")"
  if [ -z "$token" ]; then echo "No grader token found. Run: $0 on" >&2; exit 1; fi
  printf '%s/console/#token=%s&operator=%s' "$URL" "$token" "$NAME" | pbcopy
  echo "Private grader link copied to the clipboard (opens signed in as \"$NAME\")."
  echo "Paste it into an email to the professor only."
  unset token
}

case "${1:-}" in
  on)
    remote "sudo k3s kubectl -n relayguard get secret relayguard-grader >/dev/null 2>&1 || \
      sudo k3s kubectl -n relayguard create secret generic relayguard-grader \
        --from-literal=token=\"\$(openssl rand -hex 24)\" >/dev/null"
    remote "sudo k3s kubectl apply -f -" < deploy/k3s/grader/grader.yaml
    remote "sudo k3s kubectl -n relayguard rollout status deploy/ops-console-grader --timeout=120s"
    copy_link
    echo "The HTTPS certificate can take a minute on first deploy."
    ;;
  link)
    copy_link
    ;;
  off)
    remote "sudo k3s kubectl delete -f - --ignore-not-found" < deploy/k3s/grader/grader.yaml
    remote "sudo k3s kubectl -n relayguard delete secret relayguard-grader relayguard-grader-tls --ignore-not-found"
    echo "Grader console removed; the old link no longer works."
    ;;
  *)
    echo "usage: $0 on | link | off" >&2; exit 2
    ;;
esac
