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
