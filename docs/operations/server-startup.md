# Server startup measurements

For a developer changing how a server image starts (bundling, runtime,
base image), this page shows how to measure cold start and memory before and
after, and records the current baseline.

Every hosted service scales to zero, so its cold start is on the user's path.
The rollup is [#3955](https://github.com/akoita/draft-loop/issues/3955).

## Measure a local build

`scripts/measure-startup.mjs` launches a service several times, times each
launch until its health address first answers 2xx, then reads the memory the
service holds. It prints one JSON line with the median, p95, minimum and
maximum.

Prerequisites: Node 24.22.1, Bun 1.5.0, `pnpm install`, and for the API a Postgres
migrated with `apps/worker/src/migrate.ts` plus an environment file
([Local server stack](local-server-stack.md) lists the settings).

```sh
# The Bun executable (default); settings come from the environment file.
pnpm --filter @draft-loop/page-fetcher compile
echo PORT=21001 > /tmp/fetcher.env
node scripts/measure-startup.mjs --runs 5 --env-file /tmp/fetcher.env \
  --health http://127.0.0.1:21001/healthz -- apps/page-fetcher/dist/page-fetcher

# The Node fallback: an esbuild bundle.
node scripts/bundle-service.mjs apps/page-fetcher src/main.ts
node scripts/measure-startup.mjs --runs 5 --env-file /tmp/fetcher.env \
  --health http://127.0.0.1:21001/healthz -- node --enable-source-maps apps/page-fetcher/dist/main.mjs

# A built image: each run is `docker run` with port 8080 published on a free port.
docker build -f apps/page-fetcher/Dockerfile -t draft-loop-page-fetcher:local .
node scripts/measure-startup.mjs --image draft-loop-page-fetcher:local --health /healthz
```

Expected output:

```json
{"target":"…","runs":5,"startupMs":{"median":149,"p95":198,"min":140,"max":198},"memoryMb":{"median":73,"p95":73,"min":72,"max":73}}
```

With `--image`, the line adds `imageMb`, the image size. If a run never
answers, the script stops after `--timeout-ms` (60,000 by default) and says
whether the service exited.

## Measure the hosted service

Read these Cloud Run metrics per service over 7 days, before and one week
after a change:

| Metric | What it shows |
| --- | --- |
| `run.googleapis.com/container/startup_latencies` (p50, p95) | Image pull plus start until the service listens |
| `run.googleapis.com/request_latencies` (p50, p95) | Warm request latency; must not regress |
| `run.googleapis.com/container/memory/utilizations` | Memory held against the instance limit |

## Baseline

Local measurements on 2026-12-19, five runs each, in a cloud container with a
few shared cores. Compare only numbers taken on the same machine.

| Service | Start | Time to first health answer (median) | Memory (median) |
| --- | --- | --- | --- |
| Page fetcher | Node bundle (#3956) | 149 ms | 73 MB |
| MCP server | Node bundle (#3956) | 297 ms | 96 MB |
| API | Node bundle, against local Postgres | 2,248 ms | 427 MB |

Before #3956 the fetcher started through `tsx` in 307–380 ms, and the worker
took 6.4–8.0 s to load its code, against 1.7 s bundled.

The Bun 1.5 AOT spike measured the same services at 16 ms, 35 ms and 223 ms,
holding 29 MB, 34 MB and 112 MB
([#3958](https://github.com/akoita/draft-loop/issues/3958)).

### Production after the Bun switch

Production moved to Bun on 2026-12-19 (server-v0.26.179). Cloud Run's system
logs give each instance's start: from "Starting new instance" to its startup
probe passing, image pull included. Keycloak did not change and serves as the
control.

| Service | Node (2026-12-12 to 12-19), median / p95 | Bun (2026-12-19 to 12-26), median / p95 | Starts (Node / Bun) |
| --- | --- | --- | --- |
| API | 10.6 s / 14.7 s | 4.6 s / 4.7 s | 72 / 12 |
| MCP server | 4.1 s / 6.1 s | 2.0 s / 2.1 s | 144 / 80 |
| Page fetcher | 3.7 s / 5.0 s | 2.5 s / 4.4 s | 20 / 6 |
| Keycloak (control) | 17.7 s / 18.2 s | 17.7 s / 17.9 s | 94 / 7 |

Warm API request latency per route did not regress. Two examples:
`GET /v1/workspaces/:id/activity` 174 → 169 ms median, and
`GET /v1/workspaces` 93 → 17 ms. The worker runs as a job with no probe, and
memory is not in the logs; read both from Cloud Monitoring.

To repeat the reading, run the iac "Read logs" workflow on prod with
`logName:"varlog%2Fsystem" AND (textPayload:"Starting new instance" OR textPayload:"STARTUP")`
and pair each start with the next probe line.

## Roll back a Bun image

Every server image runs on Bun by default (#3955). To take one service back to
Node:

1. In Cloud Run, send all of that service's traffic to its previous revision.
   This takes effect at once and needs no build.
2. Build its image with `--build-arg RUNTIME=node` in the next release.
   Locally, `DRAFT_LOOP_RUNTIME=node pnpm server:up --build` does the same for
   the Compose stack.

Expected result: the service starts its esbuild bundle with
`node --enable-source-maps` and answers its health check as before.
