# RelayGuard on one-node k3s (AWS EC2)

Live at **https://relayguard.duckdns.org** (ops console). Traces: **/jaeger**.

| | |
|---|---|
| Server | EC2 `m7i-flex.large` (2 vCPU, 8 GB), Ubuntu 24.04, 30 GB gp3, us-east-2 |
| Address | Elastic IP `77.113.109.110`, DNS via DuckDNS `relayguard.duckdns.org` |
| Cluster | k3s (Traefik ingress, `local-path` default StorageClass) + cert-manager |
| Open ports | 22 (SSH, allow-listed IPs only), 80, 443. Nothing else is public. |

## What runs where

| Kind | Services | Storage |
|---|---|---|
| **StatefulSet + PVC** | Postgres (5 Gi), Kafka KRaft (5 Gi), Iggy (3 Gi), Temporal dev server (2 Gi, SQLite history) | persistent |
| Deployment | ingest-bridge, delivery-worker ×2, toxiproxy, sms-adapter-primary/secondary, push-email-adapter, oracle, demo-trigger, ops-console ×2, Jaeger | ephemeral only (`readOnlyRootFilesystem`, `emptyDir` /tmp) |
| Job | kafka-init (topics), iggy-init (stream/topic) | none |

- **Load balancing:** the `ops-console` Service spreads public requests over 2 pods;
  the 2 delivery workers share one Kafka consumer group, so partitions are split
  between them and rebalance if one dies. PodDisruptionBudgets keep at least one of each up.
- **Commit control:** unchanged from docker-compose: Postgres idempotency keys and
  delivery ledger, Kafka append-only log, Temporal workflow history.
- **Public surface:** only the ops console and Jaeger UI, through Traefik with a
  Let's Encrypt certificate (HTTP redirects to HTTPS). Anyone can view the console
  (dashboard, DLQ, metrics; test data only). `PUBLIC_DEMO=true` makes it read-only:
  replay, kill switch and agent approval return 403. The "Run demo" trigger stays
  available because it is bounded (3 events, then a cooldown).
- **Observability:** ingest-bridge, delivery workers, adapters and oracle export OTLP/HTTP to `jaeger:4318`.

Manifests mirror `docker-compose.yml` (same service names, ports, scripts), so the
code needs no changes. Repo files are loaded into ConfigMaps by `deploy.sh`:
`infra/postgres/init/*.sql` (001 → 009, run on first start of an empty database),
`infra/kafka/create-topics.sh`, `infra/iggy/init.py`, `infra/toxiproxy/toxiproxy.json`.

## Deploy / update

On the server (`ssh -i ~/.ssh/relayguard-273.pem ubuntu@77.113.109.110`):

```sh
git clone https://github.com/SJSU-CMPE-273-Project/cmpe-273-project.git ~/relayguard   # first time
cd ~/relayguard && git pull
deploy/k3s/build-images.sh          # builds images and loads them into k3s (no registry)
deploy/k3s/deploy.sh                # config, secrets (first run only), all manifests
kubectl -n relayguard get pods
```

After rebuilding an image, restart it, e.g. `kubectl -n relayguard rollout restart deploy/ops-console`.

## Operator console (private)

`ops-console-operator` (`manifests/60-operator.yaml`) is the same console with
operator actions on: replay, kill switch, Ask the AI assistant, approve. It is not
in the Ingress, so it has no public URL. From a laptop:

```sh
deploy/k3s/operator-console.sh      # then open http://localhost:3001
```

Step-by-step demo script (checklist, what to click and say, fallbacks, Q&A):
[docs/demo/run-sheet.md](../../docs/demo/run-sheet.md).

To show the internals during Q&A (read-only, nothing secret printed), from a second terminal:
`deploy/k3s/show.sh oracle | kafka | toxiproxy | pods | deploy | all`.

Sign in with the operator token: `deploy/k3s/copy-token.sh` puts it on the clipboard without printing it. Or read it on the server, never paste it in chat:
`sudo k3s kubectl -n relayguard get secret relayguard-secrets -o jsonpath='{.data.operator-token}' | base64 -d; echo`

Secrets live only in the cluster (`relayguard-secrets`, random values created on
first deploy). To enable the DLQ agent, add a Gemini key, then restart the
operator console too (`rollout restart deploy/ops-console-operator`):

```sh
kubectl -n relayguard patch secret relayguard-secrets --type merge \
  -p '{"stringData":{"gemini-api-key":"<key>"}}'
kubectl -n relayguard rollout restart deploy/ops-console
```

## kubectl from a laptop

The API port (6443) is not public. Tunnel it over SSH:

```sh
ssh -i ~/.ssh/relayguard-273.pem -f -N -L 6443:127.0.0.1:6443 ubuntu@77.113.109.110
KUBECONFIG=~/.kube/relayguard-273.yaml kubectl -n relayguard get pods
```

## Cost

About $2.40/day (instance + Elastic IP + disk), paid from AWS credits. Stop the
instance when it is not needed; the Elastic IP and PVC data survive a stop/start.
