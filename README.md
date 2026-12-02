# Task Lab

A small React + Express + PostgreSQL application for personal infrastructure training. It has no authentication and is intended for your local lab, not production use. Infrastructure implementation belongs to you; this repository supplies no proxy, container, TLS, service, cloud or CI/CD configurations.

## Implementation verification

Verified on Windows with Node.js 22.20.0 and npm 11.4.2:

- `npm install` and a subsequent clean `npm ci` succeeded. Initial audit findings were resolved by updating Vitest; the final install reported zero vulnerabilities.
- `npm run typecheck` passed for both applications.
- `npm test` passed: 7 backend HTTP tests and 3 frontend client/statistics tests.
- `npm run build` passed for both applications after fixing an initial CSS import error.
- Temporary compiled backend processes started on ports 4000 and 4001 with separate instance IDs. Liveness and information responses passed; real database connection failure produced readiness HTTP 503. Structured startup, request and database-error logs were checked.
- Vite started on port 3000 and served the HTML and React module successfully. Browser interaction and visual layout were not automated in this verification.
- PostgreSQL tools/server were unavailable locally, so schema/seed execution and real PostgreSQL CRUD integration were **not verified**. The automated tests use a database double.
- Git status/diff checks could not run because the supplied workspace was not a Git repository. Source files were reviewed directly. No repository was initialized and nothing was committed, pushed or deployed.

The temporary verification processes were stopped. The Ubuntu WSL instructions below still require your own prerequisites and database setup.

## Architecture

The browser renders React and calls the Express JSON API using native `fetch`. Express uses `pg` with parameterized SQL to read and write PostgreSQL. Each backend process has its own connection pool (up to 10 connections); multiple processes can share one database. There is no in-memory task storage or session affinity requirement. The frontend computes statistics from the complete fetched task list and filters it locally; API consumers can also filter on the server.

```text
platform-engineering-lab/
  frontend/
    src/                 React UI, API client, diagnostic panel, client tests
    .env.example
    index.html
    package.json
    tsconfig.json
    vite.config.ts
  backend/
    src/                 Express routes, configuration, database pool, startup
    test/app.test.ts      HTTP tests using an injected database double
    .env.example
    package.json
    tsconfig.json
  database/
    schema.sql
    seed.sql
  infrastructure/
    README.md            Reserved for your work
  .gitignore
  package.json
  package-lock.json
  README.md
```

## Prerequisites and installation (Ubuntu WSL)

Use Node.js 22.12 or newer, npm, and a running local PostgreSQL server with `psql`. Install and operate these prerequisites yourself as part of the lab. The commands below are Bash commands run in Ubuntu WSL from this project's root. If working on Windows too, install dependencies separately in each OS; do not reuse Windows `node_modules` inside WSL.

```bash
cd /mnt/c/Users/mosta/OneDrive/Desktop/small-app/platform-engineering-lab
node --version
npm --version
psql --version
npm ci
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Edit `backend/.env` to supply your local database URL. The example password is a placeholder, not a working credential. The `.env` files are ignored by Git. npm workspaces install both applications with one `npm ci`; use `npm install` when intentionally changing dependencies.

## Initialize your development database

For a fresh local PostgreSQL installation, open the administrator SQL shell:

```bash
sudo -u postgres psql
```

Create a non-superuser role and a database, then use the interactive password prompt so a password is not placed in shell history:

```sql
CREATE ROLE task_lab LOGIN;
\password task_lab
CREATE DATABASE task_lab OWNER task_lab;
\q
```

If this role or database already exists, reuse it; do not drop or recreate it. Set `DATABASE_URL` in `backend/.env` using the role, password, host, port and database name. Percent-encode special characters in URL credentials. Keep this file private.

Run the SQL files as the application role. `-W` prompts for its password; it does not save it in the command:

```bash
psql -h 127.0.0.1 -p 5432 -U task_lab -d task_lab -W -v ON_ERROR_STOP=1 -f database/schema.sql
psql -h 127.0.0.1 -p 5432 -U task_lab -d task_lab -W -v ON_ERROR_STOP=1 -f database/seed.sql
```

The schema creates the table only if absent. It is not a migration system and does not repair an incompatible existing table. The seed adds three samples only when the table is empty. Neither script drops or truncates data. Run initialization manually once, not automatically on backend startup. `updated_at` is updated by the API on PATCH; direct SQL edits must maintain it themselves.

## Run locally

In one WSL terminal, from the project root:

```bash
npm run dev:backend
```

In another:

```bash
npm run dev:frontend
```

Open **http://127.0.0.1:3000**. Defaults are loopback-only: frontend 3000, backend 4000, PostgreSQL 5432. The Vite server fails if its port is busy rather than silently switching ports. The backend can start without a reachable database: tasks fail safely and readiness returns 503 while liveness remains healthy. Database acquisition is bounded to 2 seconds, and queries to 3 seconds; a readiness check can therefore take approximately 5 seconds in a failure case.

The UI supports create, edit, complete, delete (with confirmation), status filters, totals, refresh, loading, empty and error states. Status values are `pending`, `in_progress` and `completed`. Title is required (1–200 characters after trimming), description is optional (up to 5,000 characters), and PATCH must provide at least one recognized field. Task IDs are positive integers. All dates are stored as PostgreSQL timestamps with time zone and returned as ISO timestamps.

## Environment variables

Backend (`backend/.env`, read when the process starts):

| Variable               | Default / requirement                                                                     |
| ---------------------- | ----------------------------------------------------------------------------------------- |
| `DATABASE_URL`         | Required PostgreSQL connection URL; include local credentials privately                   |
| `NODE_ENV`             | Unset by default; set `development` for diagnostics; `production` disables them           |
| `APP_NAME`             | `task-api`                                                                                |
| `INSTANCE_ID`          | `backend-a`; 1–80 letters, digits, `.`, `_`, `-`                                          |
| `HOST`                 | `127.0.0.1`; can be changed later for your container/network experiments                  |
| `PORT`                 | `4000`; integer 1–65535                                                                   |
| `CORS_ORIGINS`         | `http://127.0.0.1:3000,http://localhost:3000`; comma-separated exact origins, no wildcard |
| `ENABLE_LAB_ENDPOINTS` | Disabled unless exactly `true` **and** `NODE_ENV=development`                             |

Frontend (`frontend/.env`):

| Variable                | Default / requirement                                             |
| ----------------------- | ----------------------------------------------------------------- |
| `FRONTEND_HOST`         | `127.0.0.1`; Vite development listening host                      |
| `FRONTEND_PORT`         | `3000`; Vite development listening port                           |
| `VITE_API_BASE_URL`     | `http://127.0.0.1:4000/api`; include the `/api` prefix            |
| `VITE_ENABLE_LAB_PANEL` | Panel enabled only when exactly `true` and Vite is in development |

Restart development servers after editing environment files. Exported shell variables take precedence over `.env` values. npm workspace commands run in their package directories, so dotenv finds `backend/.env`.

### Direct and reverse proxy modes

Direct development uses `VITE_API_BASE_URL=http://127.0.0.1:4000/api`. If you change the frontend origin, add that exact origin to backend `CORS_ORIGINS`. CORS is a browser policy, not authentication or a firewall.

For your future same-origin reverse proxy experiment, set `VITE_API_BASE_URL=/api`. The browser will request `/api/tasks` on the origin serving the frontend. You are responsible for routing that path to the backend while preserving the `/api` prefix. There is intentionally no Vite proxy or NGINX configuration. Relative mode will not reach the backend on the standalone Vite server until you provide routing. If your browser sends an Origin header, include your chosen origin in `CORS_ORIGINS`.

Vite embeds `VITE_*` values in JavaScript **at build time**; changing a server environment variable after building does not change existing static files. Rebuild for a different API URL. Never put secrets into any `VITE_*` variable. See [Vite environment documentation](https://vite.dev/guide/env-and-mode).

## Run two backend instances

Use the same `backend/.env` database URL in both terminals. Shell overrides take precedence:

```bash
# Terminal A, project root
INSTANCE_ID=backend-a PORT=4000 npm run dev:backend
```

```bash
# Terminal B, project root
INSTANCE_ID=backend-b PORT=4001 npm run dev:backend
```

Both use the same tasks. Every response has `X-Instance-ID`; diagnostic JSON also includes `instance_id`. Point the frontend at one instance directly, or later at your own proxy. This application does not implement load balancing. Last write wins for concurrent edits; refresh to see changes from another browser or process.

## Build and run compiled code

```bash
npm run typecheck
npm test
npm run build
npm run start:backend
```

Build outputs are `frontend/dist/` (static assets) and `backend/dist/` (compiled JavaScript). The compiled backend still reads `backend/.env` when started via the root npm script. Production environment example:

```bash
NODE_ENV=production npm run start:backend
```

All lab routes return 404 in this mode, even if the enable flag is true. Standard frontend builds omit the diagnostic panel regardless of its flag. To observe proxies through the panel, use the development server with the panel flag enabled; use curl for diagnostics when serving the normal static build. You provide static hosting and infrastructure configuration.

## API reference

Use `http://127.0.0.1:4000` as the backend base URL. Replace the port with `4001` when checking your second instance.

### Quick endpoint checks

To enable the six diagnostic endpoints (`health`, `ready`, `info`, `request-info`, `slow`, and `error`), set these values in `backend/.env` and restart the backend:

```env
NODE_ENV=development
ENABLE_LAB_ENDPOINTS=true
```

Start the backend from the project root with `npm run dev:backend`, then run these commands in another terminal:

```bash
curl -i http://127.0.0.1:4000/api/health
curl -i http://127.0.0.1:4000/api/ready
curl -i http://127.0.0.1:4000/api/info
curl -i http://127.0.0.1:4000/api/tasks
```

- Health returns HTTP 200 while the backend is running, even if PostgreSQL is unavailable.
- Readiness returns HTTP 200 when PostgreSQL is reachable and HTTP 503 when it is unavailable.
- Info identifies the backend instance that handled the request.
- Task endpoints require PostgreSQL and the initialized schema. List tasks with `/api/tasks`, or filter with `/api/tasks?status=pending`; valid statuses are `pending`, `in_progress`, and `completed`.
- Diagnostic endpoints return HTTP 404 when disabled. The intentional error endpoint returns the requested allowed error status by design.

The table below lists every endpoint; the [curl examples](#direct-curl-examples) include creating, editing, completing and deleting a task, plus request inspection, delays and intentional errors.

### Available endpoints

| Method and path             | Behavior                                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `GET /api/tasks`            | 200 `{ "tasks": [...] }`; optional `?status=pending` (or another valid status)                                     |
| `GET /api/tasks/:id`        | 200 `{ "task": {...} }`, or 404                                                                                    |
| `POST /api/tasks`           | JSON title, optional description/status; 201 with task and Location header                                         |
| `PATCH /api/tasks/:id`      | Partial JSON title/description/status; 200 with updated task, or 404                                               |
| `DELETE /api/tasks/:id`     | 204 with no body, or 404                                                                                           |
| `GET /api/health`           | Lab only: 200 status, instance name/ID, PID and uptime in seconds                                                  |
| `GET /api/ready`            | Lab only: `SELECT 1`; 200 ready or 503 dependency unavailable                                                      |
| `GET /api/info`             | Lab only: application name, instance, PID, configured port, hostname, uptime, timestamp                            |
| `GET /api/request-info`     | Lab only: method, original URL with query values redacted, Host, socket remote address, selected forwarded headers |
| `GET /api/slow?delay=5000`  | Lab only: delayed 200; integer delay 0–10000 ms, default 5000                                                      |
| `GET /api/error?status=500` | Lab only: intentional 400, 404, 500 or 503; default 500                                                            |

Errors use `{ "error": { "message": "..." }, "instance_id": "..." }`. Invalid input gives 400, disallowed browser origins 403, unknown routes/tasks 404, oversized JSON 413, and unexpected task/database failures 500. Readiness gives 503 for database failure. A readiness success confirms connectivity, not schema initialization. JSON bodies are limited to 16 KB.

The request-info endpoint never returns cookies or authorization headers. Query values are redacted because URLs can contain secrets. Forwarded headers are returned only as untrusted diagnostic values; Express `trust proxy` is false. Configure proxy trust deliberately if you extend the application later. Do not put secrets in diagnostic headers. The diagnostic panel shows each metric's latest observation; different checks can hit different backend instances, so it does not claim they describe one atomic snapshot.

Logs are JSON lines containing timestamps and instance IDs. Request completion logs include method, path (without query values), status and duration in milliseconds. Startup, shutdown and database errors are also logged. Database error details are deliberately omitted to avoid exposing credentials. No request bodies, cookies, authorization headers or connection URLs are logged.

### Direct curl examples

```bash
curl -i http://127.0.0.1:4000/api/health
curl -i http://127.0.0.1:4001/api/info
curl -i http://127.0.0.1:4000/api/ready
curl -i 'http://127.0.0.1:4000/api/tasks?status=pending'
curl -i http://127.0.0.1:4000/api/tasks \
  -H 'Content-Type: application/json' \
  -d '{"title":"Practice curl","description":"Inspect response headers"}'
# Replace 1 below with an ID returned by create/list.
curl -i http://127.0.0.1:4000/api/tasks/1
curl -i -X PATCH http://127.0.0.1:4000/api/tasks/1 \
  -H 'Content-Type: application/json' -d '{"status":"completed"}'
curl -i -X DELETE http://127.0.0.1:4000/api/tasks/1
curl -i http://127.0.0.1:4000/api/request-info -H 'X-Forwarded-For: 203.0.113.10'
curl -i 'http://127.0.0.1:4000/api/slow?delay=5000'
curl -i 'http://127.0.0.1:4000/api/error?status=503'
```

## Tests and troubleshooting

`npm test` runs backend HTTP tests with an injected database double and frontend API-client/statistics tests. They need neither PostgreSQL nor secrets, and are suitable for a future CI workflow you implement. These are **not database integration tests**. They verify parameterization, HTTP response contracts, validation, safe errors, CORS, diagnostic gating, readiness failure and delayed/error responses. `npm run typecheck` checks application TypeScript; `npm run build` compiles both applications.

For manual database verification after initialization: list tasks, create one, fetch it, update it, then delete that newly created task. Check that a second backend sees the same data. Do not delete pre-existing tasks just to verify the API.

If the UI reports a connection error, check backend startup, `VITE_API_BASE_URL`, and exact CORS origins. A 503 readiness response suggests database connectivity or credentials; healthy readiness with failing task requests can mean the schema has not been initialized. An unexpected HTML response usually means your API URL or future proxy routing points at the frontend instead. A diagnostic 404 means diagnostics are disabled or routing is wrong. Restart after changing environment files. The application deliberately does not paginate, authenticate users, or coordinate concurrent edits; keep the dataset small and the service local.
#   s m a l l - a p p - t o - p r a c t i c e - p r o x i e s -  
 #   s m a l l - a p p - t o - p r a c t i c e - p r o x i e s  
 