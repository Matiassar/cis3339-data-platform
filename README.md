# CIS 3339 Data Platform

A MEVN (MongoDB, Express, Vue 3, Node.js) web application that helps nonprofit organizations and their Community Health Workers record clients, offer services, run events, and register clients for those events. A dashboard summarizes recent event attendance and clients by ZIP code.

One database supports multiple organizations; each running instance is configured for a single organization through `ORG_ID`.

The assignment and task list are in [`Project-README.md`](Project-README.md).

## Credits

This project has been developed over time by students in the CIS 4339 course. The template this team started from was based on work by:

- Jeremy Griffith and Edwin Charly (Spring 2023)
- Elliot Farmer Garcia, Agatha Molski, and Chris Blanco (Fall 2022)

## Prerequisites

| Tool | Version |
| --- | --- |
| Node.js | **22 or 24 (LTS)**, as used by the team and CI. Check with `node --version`. |
| npm | Comes with Node.js |
| Git | Any recent version |
| MongoDB | Local MongoDB or a MongoDB Atlas cluster configured in `backend/.env` |

## Repository layout

```text
backend/                 Express REST API
  app.js                 App setup, database connection, routes
  auth/                  JWT authentication middleware
  models/                Mongoose schemas
  routes/                Client, event, service, org, and user routes
  scripts/db-init.js     Creates the org, demo users, and sample data
frontend/                Vue 3 single-page app (Vite, Pinia, Vue Router, Tailwind)
  src/api/api.js         Axios client + the one error-handling interceptor
  src/composables/       Shared logic (useApi)
  src/utils/             Shared helpers (formatDate)
  src/views/             Pages
  src/components/        Charts and reusable components
.github/                 CI build check and pull request template
```

## Quick start

```powershell
git clone https://github.com/Matiassar/cis3339-data-platform.git
cd cis3339-data-platform
```

**Terminal 1: backend**

```powershell
cd backend
npm install
npm run db:init
npm start
```

You should see `Server listening on port 3000` and `Database connection Success!`.

**Terminal 2: frontend**

```powershell
cd frontend
npm install
npm run dev
```

Open <http://localhost:5173> and log in with one of the demo users below.

> If `npm install` prints an `install-scripts` warning about **bcrypt**, run `npm rebuild bcrypt` in `backend/` before starting it.

> If the backend prints `querySrv ECONNREFUSED`, your network is blocking the DNS lookup used by `mongodb+srv://` addresses. Use the standard `mongodb://` connection string from Atlas, which lists the cluster hosts directly, in your local `backend/.env`.

## Demo users

| Role | Username | Password | Can do |
| --- | --- | --- | --- |
| Viewer | `user` | `user` | View clients, events, services, and the dashboard |
| Editor | `admin` | `admin` | Everything a viewer can, plus create, edit, delete, and register clients for events |

These are local development defaults. Use separate usernames and strong passwords for the hosted demo. The seed script stores password hashes.

## Environment files

The real `.env` files are **not committed** (the repository is public). Copy the provided templates and fill in the values:

```powershell
# from the repo root
copy backend\.env.example backend\.env
copy frontend\.env.example frontend\.env
```

Course grading environment files are submitted separately via Canvas. Keep the hosted demo settings separate from local and course settings.

### `backend/.env`

| Variable | Purpose |
| --- | --- |
| `MONGO_URL` | MongoDB connection string, including the `dataplatform` database name |
| `PORT` | Port the API listens on (`3000`) |
| `ORG_ID` | The organization this instance serves; every client, event, and service query is scoped to it |
| `JWT_SECRET` | Secret used to sign and verify login tokens |
| `CORS_ORIGIN` | The frontend origin allowed to call the API (`http://localhost:5173` in development) |
| `SEED_VIEWER_USERNAME` / `SEED_VIEWER_PASSWORD` | Viewer account created by the seed script |
| `SEED_EDITOR_USERNAME` / `SEED_EDITOR_PASSWORD` | Editor account created by the seed script |

### `frontend/.env`

| Variable | Purpose |
| --- | --- |
| `VITE_ROOT_API` | Base URL of the backend API, e.g. `http://localhost:3000` |

`VITE_ROOT_API` is read **when the app is built or the dev server starts**, not while it runs. After changing it, restart `npm run dev` or rebuild. `npm run build` fails with a clear message if it is missing, so a build can never silently point at the wrong server.

## Database setup

```powershell
cd backend
npm run db:init
```

This creates, in the database from `MONGO_URL`:

- the organization matching `ORG_ID`
- the `user` (viewer) and `admin` (editor) accounts, with bcrypt-hashed passwords
- 16 clients, 15 services, and 15 events with registrations (enough to test sorting and paging)

It is safe to run more than once: records are matched by a fixed key, so nothing is duplicated and nothing existing is deleted. It also creates the indexes the app relies on (unique login per org, org-scoped lookups) and prints a summary such as `Initialization complete: { org: 1, users: 2, clients: 16, services: 15, events: 15 }`.

To wipe this organization's data and re-seed from scratch (destructive), pass the explicit flag:

```powershell
npm run db:init -- --reset
```

## Production build (D2)

```powershell
cd frontend
npm install
npm run build      # outputs static files to frontend/dist
npm run preview    # serves dist at http://localhost:4173
```

- `npm run build` must exit with code 0. CI runs it on every pull request.
- `npm run preview` (or the older alias `npm run serve`) serves the **production** build, not the dev server. Use it for demos.
- The backend must be running (and `CORS_ORIGIN` must allow the preview's origin) for the preview to load data.

## Tests (bonus)

```powershell
cd frontend
npm install
npm test           # runs once: 15 unit tests for useApi and the API error interceptor
npm run test:watch # re-runs on file changes while developing
```

- Tests use [Vitest](https://vitest.dev/) and live in `frontend/tests/`.
- The interceptor tests start a small fake HTTP server inside the test file, so **they never touch the team's backend or database**.
- CI runs `npm test` on every pull request, after the build.

## Deployment (D2)

Render serves the Vue production build as a static site and runs the Express API on a Free Web Service. The API connects to a dedicated MongoDB Atlas Free cluster with synthetic demo data.

The hosted frontend, API, and health check URLs are pending deployment. Confirm B2 (#33) is merged and included in the revision before deploying the API publicly.

### Atlas and demo data

1. Create a dedicated Atlas project and Free (M0) cluster. Create a password-authenticated user with `readWrite` on `dataplatform` only.
2. Temporarily allow your current public IP in Atlas Network Access for seeding. In the Render API service's **Connect > Outbound** panel, get the outbound CIDR ranges and add them to Atlas for the API. Remove the temporary seeding entry when finished. Use the listed CIDRs and avoid an unrestricted entry.
3. Copy the Atlas driver connection string, include `/dataplatform` before its query string, and percent-encode any special characters in the database password.
4. Use Node.js 22. Generate a new 24-character hex `ORG_ID` from 12 random bytes. Generate a separate JWT signing secret from at least 48 random bytes and choose distinct demo usernames and strong passwords. Store credentials in a password manager or a private local file.
5. From `backend/`, install dependencies with `npm install`. Export `MONGO_URL`, `ORG_ID`, and all four `SEED_*` variables from the deployment settings into the seeding process. Verify the URI targets the dedicated Atlas cluster before running `npm run db:init`. Use the default non-destructive mode. The script creates the organization, both demo accounts, synthetic records, and indexes. It leaves existing account passwords in place if run again.

### Render API

1. In Render, create a **Web Service** linked to this GitHub repository. Select the D2 deployment branch once it contains the reviewed B2 merge, or select `main` after both changes are merged.
2. Use these service settings.

   | Setting | Value |
   | --- | --- |
   | Runtime | Node |
   | Instance type | Free |
   | Root directory | `backend` |
   | Build command | `npm install` |
   | Start command | `node app.js` |
   | Health check path | `/health` |

3. Set `NODE_VERSION` to `22.x` and `SKIP_INSTALL_DEPS` to `true` so the build command handles installation. Set `MONGO_URL`, `ORG_ID`, and `JWT_SECRET` using the deployment values. Set `CORS_ORIGIN` to the exact HTTPS origin of the static site, without a trailing slash. If the static site URL hasn't been assigned yet, use `https://frontend.invalid` temporarily and replace it after creating the static site. Render supplies `PORT`. The API does not need the seed account passwords.
4. Allow the service's outbound CIDRs in Atlas, then deploy or retry the deployment. Copy the HTTPS service URL from the dashboard.

### Render frontend

1. Create a **Static Site** linked to the same repository and branch.

   | Setting | Value |
   | --- | --- |
   | Root directory | `frontend` |
   | Build command | `npm install --include=dev && npm run build` |
   | Publish directory | `dist` |

2. Set `NODE_VERSION` to `22.x`, `SKIP_INSTALL_DEPS` to `true`, and `VITE_ROOT_API` to the API service's public HTTPS URL. The API URL is embedded in the bundle at build time. Rebuild after changing it.
3. Under **Redirects/Rewrites**, add a **Rewrite** from `/*` to `/index.html`. This lets Vue Router handle a direct request or refresh at `/clientdetails/:id`.
4. Copy the static site's public HTTPS origin into the API service's `CORS_ORIGIN` and redeploy the API.

The repository does not track npm lockfiles, so Render uses `npm install`, as CI does. Render Free web services can sleep when idle, so allow time for the first request before a demo. Web services and static sites share workspace bandwidth and build quotas. Atlas Free clusters have storage and throughput limits. [Render Free limits](https://render.com/docs/free) · [Atlas Free limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/)

### Verify the hosted build

1. Check the Render startup logs and request `/health` while logged out. Expect HTTP 200 and `{"status":"ok","db":"connected"}`.
2. Open the static site and sign in as the viewer and editor separately. Verify the dashboard and the clients, services, and events pages. Confirm the viewer can read records and receives HTTP 403 on protected writes. As the editor, create, update, and delete disposable synthetic records.
3. Open a client detail page and refresh it. Confirm the URL still loads the same client and the login persists. Check the browser network and console panels for API failures and Vue warnings.
4. Check both CORS responses using the actual base URLs. The first response should include `Access-Control-Allow-Origin` matching the static site. The second must not authorize `https://example.com`.

   ```sh
   curl -i -X OPTIONS "$API_URL/clients" -H "Origin: $FRONTEND_URL" \
     -H 'Access-Control-Request-Method: GET' -H 'Access-Control-Request-Headers: authorization'
   curl -i -X OPTIONS "$API_URL/clients" -H 'Origin: https://example.com' \
     -H 'Access-Control-Request-Method: GET'
   ```

5. Verify error responses contain a readable JSON error and no stack trace, database error object, or credentials. Record the verified frontend, API, and health check URLs here and use the hosted static site for the final demo.

## Development workflow

- Never push to `main`. Create a branch per task (`feature/f3-datatable`, `fix/...`), open a pull request, and include `Closes #<issue>` in the description.
- Every PR needs a green CI check (frontend build + unit tests + backend syntax check) and one teammate's approval.
- Merge with a regular **merge commit** so each person's commits stay in the history.
- Run `git switch main` and `git pull` before starting new work each day.

## Known limitations

- **Vite 3 and Vitest 0.25 advisories.** Dependabot reports advisories in Vite 3, its `launch-editor` helper, and Vitest's UI server. They affect only the local dev server (`npm run dev`) and the Vitest UI (`vitest --ui`, which this project never runs; tests use `vitest run`). The production build in `dist` is not affected. Don't expose the dev server with `--host`, and stop it when not in use. Upgrading Vite and Vitest (major-version changes) is planned for Sprint 3.
- **Viewers can type into form fields on details pages,** but Update, Delete, and Register are disabled, so nothing is saved. Locking the fields themselves is a planned polish item.
- **Environment files are not in the repository.** Because the repo is public, `backend/.env` and `frontend/.env` are kept out of version control (`.gitignore`) and submitted via Canvas for grading instead. `.env.example` templates document the required variables. The credentials used earlier in the project (and still present in older git history) were rotated after the repo was made public, so the historical values no longer work. Safeguards remain in place: a dedicated course-only Atlas cluster, a least-privilege database user (`readWrite` on `dataplatform` only — no user/network/cluster management), and `npm run db:init` to restore data if needed. `main` is protected (pull request + passing CI required; no direct pushes or force-pushes).