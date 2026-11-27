# Microservices Layout

The project supports two runtime modes:

- Monolith: `npm run dev`
- Microservices: gateway + domain services

## Public services

- `api-gateway` (`5000`)
- `auth-service` (`5001`)
- `identity-service` (`5002`)
- `scheduling-service` (`5003`)
- `stats-service` (`5004`)

Public API ownership:

- `auth-service`: `/api/auth/*`
- `identity-service`: `/api/users/*`, `/api/coffee-shops/*`
- `scheduling-service`: `/api/shifts/*`, `/api/wishes/*`, `/api/penalties/*`
- `stats-service`: `/api/stats/*`

## Internal APIs

Internal APIs are private service-to-service endpoints protected by `x-service-token`:

- `identity-service`: `/internal/identity/*`
- `scheduling-service`: `/internal/scheduling/*`

Used for:

- token auth -> user resolution (`authMiddleware`)
- login delegation (`auth-service` -> `identity-service`)
- stats orchestration (`stats-service` -> `scheduling-service` + `identity-service`)
- scheduling validations (user/coffee shop checks via `identity-service`)

## Data ownership

- `identity-service`: user and coffee shop data (`MONGODB_DB_NAME=simple-coffee-identity`)
- `scheduling-service`: shifts/wishes/penalties (`MONGODB_DB_NAME=simple-coffee-scheduling`)
- `auth-service`: stateless token service (no Mongo required)
- `stats-service`: orchestration service (no Mongo required)

## Local run

Run each service in a separate terminal:

```bash
npm run dev:identity-service
npm run dev:scheduling-service
npm run dev:stats-service
npm run dev:auth-service
npm run dev:gateway
```

## Docker run

```bash
docker compose -f docker-compose.microservices.yml up --build
```

## Docker run (production)

```bash
cp .env.microservices.production.example .env.microservices.production
docker compose --env-file .env.microservices.production -f docker-compose.microservices.prod.yml up -d --build
```

## Mongo Transactions

- MongoDB transactions are enabled via single-node replica set (`rs0`) in Docker.
- Mongo container is built from `docker/mongo/Dockerfile` and starts with:
  - `--replSet rs0`
  - `--auth`
  - `--keyFile /data/configdb/mongo-keyfile`
- `mongo` runs with `--replSet rs0`, and `mongo-rs-init` initializes replica set automatically.
- Services use retry on Mongo connect startup, so they wait until replica set is ready.
- In production, use replica set topology as well (single node for small setups or multi-node for HA).

## Swagger Docs

After startup, Swagger UI is available at:

- `http://localhost:5000/docs` (gateway)
- `http://localhost:5001/docs` (auth-service)
- `http://localhost:5002/docs` (identity-service)
- `http://localhost:5003/docs` (scheduling-service)
- `http://localhost:5004/docs` (stats-service)

OpenAPI JSON:

- `/docs/openapi.json` on each service

If `/docs` opens as a blank page in browser:

- hard-refresh the page (`Ctrl+Shift+R`)
- check browser console for blocked scripts
- ensure you are opening the service port directly (for identity-service: `http://localhost:5002/docs`)

## Logging

- Structured JSON logs are enabled for all services.
- Every request includes `x-request-id` in response headers.
- Use `LOG_LEVEL` (`debug`, `info`, `warn`, `error`) to control verbosity.

## Admin Seed

Administrator creation is disabled by default. To bootstrap a new database, explicitly set
`SEED_ADMIN_ON_START=true`, `SEED_ADMIN_EMAIL`, and `SEED_ADMIN_PASSWORD_HASH`
(a bcrypt hash of your own password). `SEED_ADMIN_FULL_NAME` is optional.
See the root README for instructions. Existing accounts are never overwritten.
Disable bootstrap after the first successful startup.
