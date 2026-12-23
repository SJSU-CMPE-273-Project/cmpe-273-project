# Local setup

> **Retired Dec 23, 2026.** The AWS server behind `relayguard.duckdns.org` was deleted and its IP address released after grading, so the live links and SSH commands in this document no longer work. See the [recorded demo](https://www.youtube.com/watch?v=THCjTcttdxk).

## Prerequisites
- Docker Desktop (or Docker Engine) with Compose v2
- ~6 GB free RAM for the full stack
- Apache Iggy needs a Linux kernel **5.19+**. Docker Desktop on Mac/Windows already runs a recent kernel, so this is only a concern on old Linux hosts.

## Start the platform
```bash
cp .env.example .env        # optional: change passwords/versions
make up                     # or: docker compose up -d
make ps                     # everything "running"/"healthy"; kafka-init "exited (0)"
make topics                 # should list the three notifications.* topics
```

Optional tracing UI:
```bash
make up-obs                 # adds Jaeger at http://localhost:16686
```

## What's running

| Component | Purpose | From your laptop |
|---|---|---|
| Postgres 16 (Alpine) | dedup keys, delivery ledger, DLQ, audit | `localhost:5433` (relayguard / relayguard) |
| Apache Iggy | producer ingest streams | TCP `localhost:8090`, HTTP `localhost:3000` |
| Kafka (KRaft) | event backbone | `localhost:9094` |
| Temporal dev server | durable per-account workflows | gRPC `localhost:7233`, UI http://localhost:8233 |
| Toxiproxy | chaos between worker and adapters | API `localhost:8474` |
| Jaeger (`obs` profile) | end-to-end traces | http://localhost:16686 |

Inside the compose network, services use the names instead: `postgres:5432`, `iggy:8090`, `kafka:9092`, `temporal:7233`, `toxiproxy:2100x`.

## Smoke checks
```bash
make psql                   # \dt  -> ingested_events, deliveries, ...
make kafka-tail             # watch notifications.requested
open http://localhost:8233  # Temporal UI, namespace "relayguard"
```

## Reset everything

**Warning:** `make reset` deletes all Docker Compose volumes, including local
PostgreSQL, Kafka, Iggy and Temporal data. Use it only when that data can be
discarded.

```bash
make reset                  # docker compose down -v (wipes all data)
```

## Apply new PostgreSQL migrations to an existing volume

Files mounted under `/docker-entrypoint-initdb.d` run automatically only when
Postgres initializes a fresh, empty data volume. Restarting or rebuilding the
container does **not** apply newly added init scripts. For an existing local volume,
either run `make reset` (this wipes all local data) or manually apply both new
migrations with `psql -f`, in order, preserving the existing data:

```bash
docker compose exec -T postgres psql -U relayguard -d relayguard \
  -v ON_ERROR_STOP=1 -f /docker-entrypoint-initdb.d/005_delivery_replay.sql
docker compose exec -T postgres psql -U relayguard -d relayguard \
  -v ON_ERROR_STOP=1 -f /docker-entrypoint-initdb.d/006_ops_console.sql
```

The manual commands do not wipe the volume. Confirm the migration filenames exist
in your checkout before running them. For a brand-new database volume,
`docker compose up` applies the init scripts automatically in filename order.

**PR handoff note:** reviewers and teammates upgrading an existing local database
must apply both new migrations manually, or use `make reset` only if wiping local
data is acceptable.

## Adding your service to compose
Add a block like this to `docker-compose.yml` and open a PR:
```yaml
  delivery-worker:
    build: ./services/delivery-worker-go
    depends_on:
      kafka-init: { condition: service_completed_successfully }
      postgres:   { condition: service_healthy }
      temporal:   { condition: service_started }
    environment:
      KAFKA_BOOTSTRAP: kafka:9092
      TEMPORAL_ADDRESS: temporal:7233
      TEMPORAL_NAMESPACE: relayguard
      DATABASE_URL: postgres://relayguard:relayguard@postgres:5432/relayguard
```

## Common problems
- **Kafka clients on your laptop hang:** use `localhost:9094`, not `9092` (9092 is the in-network listener).
- **Iggy exits immediately:** check `docker compose logs iggy`; usually an old kernel or a seccomp restriction.
- **Postgres host port already in use:** Compose publishes it on `localhost:5433` by default, leaving the usual local Postgres port 5432 free. Set `POSTGRES_HOST_PORT` in `.env` to choose another host port; containers still connect to `postgres:5432`.
- **Other port already in use:** something else is on 3000/8233. Stop it, or change the left side of the port mapping.
- **Schema changes not applied:** init SQL only runs on an empty volume. Apply new migration files with the commands above; `make reset` also works but deletes all Compose data.

## Public demo (AWS)

The live demo is https://relayguard.duckdns.org: one AWS EC2 server running k3s,
with only the Ops Console and Jaeger UI exposed through Traefik and HTTPS. See the
[deployment runbook](../deploy/k3s/README.md) for building images, secrets, DNS,
the private operator console and kubectl access, and the
[live demo run sheet](demo/run-sheet.md) for the demo itself.
