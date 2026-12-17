# Deployment

```text
Studio (Next.js, Vercel) ──► API (Hono Worker, Cloudflare) ──► Neon Postgres (state + artifacts)
                                   │ POST /api/run (Bearer token)
                                   ▼
                        Runner (Vercel Function, 300s) ──► Vercel Sandbox (generated code)
                                   └─► OpenRouter (agents)
```

| Piece   | Where                         | Project / name                  |
|---------|-------------------------------|---------------------------------|
| Studio  | Vercel                        | `aakaar-studio` (root `apps/studio`), live at https://aakaarstudio.vercel.app |
| Runner  | Vercel                        | `aakaar-runner` (root `apps/runner`) |
| API     | Cloudflare Workers            | `aakaar-api-production`         |
| DB      | Neon (via Vercel Marketplace) | `aakaar-db`                     |

## Secrets

- **Runner (Vercel env):** `DATABASE_URL`, `OPENROUTER_API_KEY`, `EXECUTION_RUNNER_TOKEN`. Sandbox auth is the project's OIDC token (automatic).
- **Worker (Cloudflare secrets):** `DATABASE_URL`, `EXECUTION_RUNNER_URL`, `EXECUTION_RUNNER_TOKEN`, optional `AAKAAR_MAX_GENERATIONS_PER_HOUR`.
- **Studio (Vercel env):** `NEXT_PUBLIC_API_URL` = Worker URL.

## Continuous deployment (push to `main` = live)

| Piece  | How it deploys on push to `main` | Other branches / PRs |
|--------|----------------------------------|----------------------|
| Studio | Vercel Git integration (`aakaar-studio`, root `apps/studio`) | Preview URL per push |
| Runner | Vercel Git integration (`aakaar-runner`, root `apps/runner`) | Preview URL per push |
| API    | GitHub Actions `.github/workflows/ci-deploy.yml`: unit tests + typecheck + Playwright e2e, then DB migrations, then `wrangler deploy --env production`, then a `/health` + `/ready` smoke test | Tests only, no deploy |

The Worker only deploys when every test passes; a failed run leaves the previous version live.
GitHub repository secrets used by the workflow: `CLOUDFLARE_API_TOKEN` (Workers Scripts › Edit),
`CLOUDFLARE_ACCOUNT_ID`, `DATABASE_URL` (migrations are skipped if unset). Worker runtime secrets
(`DATABASE_URL`, `OPENROUTER_API_KEY`, runner URL/token) live in Cloudflare and are kept across deploys.
Re-run a deploy without a new commit from the Actions tab (`workflow_dispatch`).

## Manual deploy

```bash
# Migrations (use the unpooled URL)
DATABASE_URL=... npx tsx packages/database/src/migrate.ts

# Runner / Studio (from repo root; project ids in .vercel or VERCEL_PROJECT_ID)
VERCEL_PROJECT_ID=<aakaar-runner id> vercel deploy --prod
VERCEL_PROJECT_ID=<aakaar-studio id> vercel deploy --prod

# Worker (token needs Account › Workers Scripts › Edit)
cd apps/api && npx wrangler deploy --env production [--secrets-file secrets.json]
```

The repo pins `pnpm@12.4.2`; Vercel installs with `npx -y pnpm@12.4.2 install --frozen-lockfile`.

## Known limits (MVP)

- No browser (Playwright) QA in the hosted runner; QA is LLM review + build/design-compliance checks.
- Accounts are email + password (PBKDF2, bearer sessions). The studio sends every "Start your website"
  through sign-up/sign-in to the dashboard, and `/discover` needs a session. The API itself still accepts
  signed-out builds (developer console, scripts); those get a claim token and count toward the global hourly cap.
  There are no per-user generation limits yet.
- Generations must finish within the runner's 300s function limit (typical: 90–220s).
- Artifacts are stored as base64 rows in `stored_objects` (fine for small static sites).
