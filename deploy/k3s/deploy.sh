#!/usr/bin/env bash
# Apply RelayGuard to the k3s cluster. Safe to re-run.
#
#   cd ~/relayguard && deploy/k3s/deploy.sh
#
# 1. creates the namespace and shared config
# 2. creates the relayguard-secrets Secret ONCE with random values (never committed);
#    set GEMINI_API_KEY in the environment on first run to enable the DLQ agent,
#    or add it later:  kubectl -n relayguard patch secret relayguard-secrets \
#                        --type merge -p '{"stringData":{"gemini-api-key":"..."}}'
# 3. loads repo files (SQL migrations, topic script, Iggy init, Toxiproxy config)
#    into ConfigMaps, so the cluster runs exactly what is in git
# 4. re-runs the one-shot init jobs and applies every manifest
set -euo pipefail
cd "$(dirname "$0")/../.."    # repo root
NS=relayguard
M=deploy/k3s/manifests

kubectl apply -f "$M/00-namespace.yaml"

if ! kubectl -n "$NS" get secret relayguard-secrets >/dev/null 2>&1; then
  echo "creating relayguard-secrets (random values)"
  rand() { openssl rand -hex 24; }
  kubectl -n "$NS" create secret generic relayguard-secrets \
    --from-literal=postgres-password="$(rand)" \
    --from-literal=iggy-password="$(rand)" \
    --from-literal=operator-token="$(rand)" \
    --from-literal=oracle-admin-token="$(rand)" \
    --from-literal=adapter-admin-token="$(rand)" \
    ${GEMINI_API_KEY:+--from-literal=gemini-api-key="$GEMINI_API_KEY"}
else
  echo "relayguard-secrets already exists (kept)"
fi

cm() {  # cm NAME --from-file=...
  local name="$1"; shift
  kubectl -n "$NS" create configmap "$name" "$@" --dry-run=client -o yaml | kubectl apply -f -
}
cm postgres-init    --from-file=infra/postgres/init
cm kafka-init       --from-file=create-topics.sh=infra/kafka/create-topics.sh
cm iggy-init        --from-file=init.py=infra/iggy/init.py
cm toxiproxy-config --from-file=toxiproxy.json=infra/toxiproxy/toxiproxy.json

# Jobs are immutable; both scripts are idempotent, so just run them again.
kubectl -n "$NS" delete job kafka-init iggy-init --ignore-not-found

kubectl apply -f "$M/"

echo
echo "Waiting for the stateful backbone..."
kubectl -n "$NS" rollout status statefulset/postgres --timeout=180s
kubectl -n "$NS" rollout status statefulset/kafka --timeout=300s
kubectl -n "$NS" rollout status statefulset/iggy --timeout=180s
kubectl -n "$NS" rollout status statefulset/temporal --timeout=180s
kubectl -n "$NS" wait --for=condition=complete job/kafka-init job/iggy-init --timeout=300s
kubectl -n "$NS" get pods -o wide
