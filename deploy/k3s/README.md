<<<<<<< HEAD
# Droplet + k3s public demo

This bundle publishes only the Ops Console through Traefik + cert-manager. It also
starts the bounded demo trigger and defines a three-replica delivery-worker
Deployment. Kafka distributes partitions between worker pods through their shared
consumer group; the Kubernetes Service load-balances the public web requests to
console replicas, not worker messages.

## Important prerequisite / current repo state

The deployment manifest expects `ghcr.io/sjsu-cmpe-273-project/delivery-worker:latest`,
but this checkout currently contains only the worker README, not worker source or a
Dockerfile. Lane 2 must publish a runnable image and confirm its env vars, Kafka
consumer-group ID, and shutdown behavior before the worker Deployment can become
Ready. The other lanes must also provide their in-cluster broker, database, Iggy,
Temporal, bridge, adapter and Oracle services. Those dependencies are referenced by
DNS and are intentionally not exposed publicly here.

## Provision the droplet

Use Ubuntu 24.04, a public IPv4 address, and at least 8 GB RAM for the single-node
stack (more is preferable when running all brokers and three workers). Point a DNS
name at the IP, or use `<droplet-ip>.nip.io` for the demo. Allow inbound SSH, HTTP
and HTTPS only (ports 22, 80 and 443); do not open database, Kafka, Temporal, Iggy,
adapter or Toxiproxy ports.

Install k3s using the official installation instructions. Confirm Traefik is ready:

```sh
kubectl get nodes
kubectl -n kube-system get pods -l app.kubernetes.io/name=traefik
```

Install cert-manager using its official manifest for the selected release, then
wait until its controller, webhook and cainjector pods are Ready.

## Publish images

Run the **Publish public demo images** GitHub Actions workflow on `main` or from
Actions → Run workflow. It publishes these public GHCR images (or edit the image
names in the manifest):

```sh
docker build -t ghcr.io/sjsu-cmpe-273-project/ops-console:latest services/ops-console-react
docker push ghcr.io/sjsu-cmpe-273-project/ops-console:latest

docker build --build-context contracts=contracts \
  -t ghcr.io/sjsu-cmpe-273-project/load-generator:latest harness/load-generator
docker push ghcr.io/sjsu-cmpe-273-project/load-generator:latest
```

Lane 2 must separately build/push the delivery-worker image before that Deployment
can start.

## Configure and apply

Edit `relayguard-demo.yaml` before applying:

- Replace the ACME email `replace-me@example.com` with a monitored address.
- Replace both `replace-with-droplet-ip.nip.io` values with the actual domain.
- Set the GHCR image names/tags if they differ.

Create the runtime Secret in the `relayguard` namespace; enter real values on the
droplet terminal and do not commit them. Generate a unique token locally in the
shell; it is stored in Kubernetes, not placed in the manifest or frontend:

```sh
export OPERATOR_TOKEN="$(openssl rand -hex 32)"
kubectl create namespace relayguard
kubectl -n relayguard create secret generic relayguard-runtime \
  --from-literal=database-url='postgresql://USER:PASSWORD@postgres:5432/relayguard' \
  --from-literal=iggy-connection-string='iggy://USER:PASSWORD@iggy:8090' \
  --from-literal=oracle-admin-token="${ORACLE_ADMIN_TOKEN:-}" \
  --from-literal=operator-token="$OPERATOR_TOKEN"
kubectl apply -f deploy/k3s/relayguard-demo.yaml
```

The manifest creates the Namespace idempotently; if the namespace already exists,
`kubectl apply` is safe. The referenced `postgres`, `iggy`, `kafka`, `temporal`,
`oracle`, and `toxiproxy` Services must already be deployed in that namespace. Keep
the application services private (`ClusterIP`).

Watch startup and certificate issuance:

```sh
kubectl -n relayguard get pods -w
kubectl -n relayguard get ingress ops-console
kubectl -n relayguard describe certificate ops-console-tls
```

When the certificate is Ready, open `https://<domain>/`. DNS must resolve to the
droplet and ports 80/443 must be reachable for the ACME HTTP-01 challenge.

## Demonstrate worker distribution

The Deployment requests three worker pods. Ensure the Kafka topic has at least
three partitions and all pods use the same consumer group (`delivery-worker`).
Then show pod readiness and consumer-group assignments:

```sh
kubectl -n relayguard get pods -l app=delivery-worker -o wide
kubectl -n relayguard logs deploy/delivery-worker --all-pods=true --prefix
```

Use the Kafka consumer-group describe command from the Kafka pod/image to show
partition assignment across members. More replicas than partitions will be idle;
replicas do not imply load sharing unless every worker joins the same consumer group.

## Compose + Caddy fallback

Use this only if k3s is not ready. Set `DOMAIN` to a hostname resolving to the
droplet, and open only SSH/HTTP/HTTPS in the droplet firewall. Docker-published
service ports are otherwise bound on the droplet host, so the firewall restriction
is required even though Caddy is the only intended public entry point.

```sh
# Replace the example IP with the droplet's public IP.
export OPERATOR_TOKEN="$(openssl rand -hex 32)"
DOMAIN=relayguard.203.0.113.10.nip.io \
POSTGRES_HOST_PORT=5434 \
PUBLIC_DEMO=true \
OPERATOR_TOKEN="$OPERATOR_TOKEN" \
docker compose -f docker-compose.yml -f docker-compose.droplet.yml up -d --build
```

Caddy obtains and renews the HTTPS certificate, then proxies to the private Compose
service network. The console's direct host mapping is loopback-only by default.
For a real end-to-end demo, Lane 2 still needs to add its worker service/image; until
then the default Compose smoke button deliberately uses the adapter-only path.

## Public/demo safety

`OPERATOR_TOKEN` is required on both public deployment paths and must be kept in a
runtime Secret/environment variable, never committed. In `PUBLIC_DEMO=true` mode,
dashboard/results reads and the fixed bounded demo button remain anonymous; replay,
producer controls and agent writes return 403 regardless of token. If the console is
ever run outside public-demo mode, operator APIs require `Authorization: Bearer`.
The three public buttons are: refresh
view, run a fixed three-event smoke test (one event/sec, 30-second cooldown), and
open the Oracle report. In k3s the trigger targets Iggy, so it needs the worker and
full internal pipeline. The test never accepts a caller-supplied command, rate,
message body, destination or target. Do not mount the Docker socket or expose
Toxiproxy/adapter admin endpoints.
=======
# RelayGuard on one-node k3s (AWS EC2)

> **Retired Dec 23, 2026.** The AWS server behind `relayguard.duckdns.org` was deleted and its IP address released after grading, so the live links and SSH commands in this document no longer work. See the [recorded demo](https://www.youtube.com/watch?v=THCjTcttdxk).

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
>>>>>>> d3bded331804a11eea16521ce0cc3271f473ea28

## Grader console (temporary, for grading)

The professor asked not to sign in, so the grader console is a middle path between the
read-only public site and the team's operator console: the same operator screens
(replay, kill switch, Ask the AI assistant, approve), opened **already signed in** from a
private link.

- **URL:** https://grader.relayguard.duckdns.org/console (only while it is turned on).
- **Private link:** `https://grader.relayguard.duckdns.org/console/#token=...&operator=Professor`.
  The page reads the token from the part after `#`, which browsers never send to the
  server (so it is not in access logs), then removes it from the address bar. The token
  stays only in that page's memory: a reload or Sign out needs the link again.
- **Its own token** (Secret `relayguard-grader`), separate from the team's operator token.
  Turning it off does not change the team's access.
- **Same limits as the operator console:** 20 replays a day, 100k Gemini tokens a day,
  synthetic data only. Every action is in `ops_audit` under the grader's name.
- **Real switches:** the producer kill switch and guardrails really change the shared
  pipeline (the public site too). Say so when sending the link.
- **Not applied by `deploy.sh`:** `grader/grader.yaml` lives outside `manifests/`.

```bash
deploy/k3s/grader.sh on     # create the token once, deploy, copy the private link to the clipboard
deploy/k3s/grader.sh link   # copy the link again
deploy/k3s/grader.sh off    # after grading: remove it; the old link stops working
```

The link is copied, never printed. Send it to the professor privately (email), never in
the README, a PR or a team channel. The console image must include the sign-in-from-link
change (rebuild with `build-images.sh` after merging).

## Public viewers: operator console, Kafka UI, Iggy Web UI, Temporal UI, Postgres

`manifests/70-viewers.yaml` puts five more screens on public HTTPS URLs (DuckDNS resolves every
subdomain to the same Elastic IP; only ports 80 and 443 are used, so the security group is unchanged):

| URL | What | Access |
|---|---|---|
| https://operator.relayguard.duckdns.org | Operator console | Operator token on every request (`copy-token.sh`) |
| https://kafka.relayguard.duckdns.org | Kafka UI (kafbat) | Open, **read-only** mode: no topic changes, producing or offset resets |
| https://iggy.relayguard.duckdns.org | Iggy Web UI | Sign in as `viewer` (`copy-token.sh iggy`); read servers/streams/topics only |
| https://iggy-api.relayguard.duckdns.org | Iggy HTTP API | Called by the Iggy Web UI from the browser; needs an Iggy login |
| https://temporal.relayguard.duckdns.org | Temporal UI | Open, write actions disabled (no cancel, terminate, signal or reset); the dev server's own UI on 8233 stays internal |
| https://postgres.relayguard.duckdns.org | pgweb | Open, `--readonly` + `--lock-session`, connected as the SELECT-only `viewer_ro` role (read-only transactions, 5 s timeout, 5 connections) |

Create the read-only Iggy user once (the password never prints):

```bash
K="sudo k3s kubectl -n relayguard"
VPW=$(openssl rand -hex 12)
$K patch secret relayguard-secrets --type merge -p "{\"stringData\":{\"iggy-viewer-password\":\"$VPW\"}}"
$K exec iggy-0 -- sh -c "iggy --transport tcp -u \"\$IGGY_ROOT_USERNAME\" -p \"\$IGGY_ROOT_PASSWORD\" user create viewer $VPW -g r_srv,r_str,r_top"
unset VPW
```

Create the read-only Postgres role once (the password never prints):

```bash
K="sudo k3s kubectl -n relayguard"
P=$(openssl rand -hex 16)
$K patch secret relayguard-secrets --type merge -p "{\"stringData\":{\"postgres-viewer-password\":\"$P\"}}"
$K exec -i postgres-0 -- sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<SQL
CREATE ROLE viewer_ro LOGIN CONNECTION LIMIT 5 PASSWORD '$P';
ALTER ROLE viewer_ro SET default_transaction_read_only = on;
ALTER ROLE viewer_ro SET statement_timeout = '5s';
GRANT CONNECT ON DATABASE relayguard TO viewer_ro;
GRANT USAGE ON SCHEMA public TO viewer_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO viewer_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO viewer_ro;
SQL
unset P
```
