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
| Studio  | Vercel                        | `aakaar-studio` (root `apps/studio`) |
| Runner  | Vercel                        | `aakaar-runner` (root `apps/runner`) |
| API     | Cloudflare Workers            | `aakaar-api-production`         |
| DB      | Neon (via Vercel Marketplace) | `aakaar-db`                     |

## Secrets

- **Runner (Vercel env):** `DATABASE_URL`, `OPENROUTER_API_KEY`, `EXECUTION_RUNNER_TOKEN`. Sandbox auth is the project's OIDC token (automatic).
- **Worker (Cloudflare secrets):** `DATABASE_URL`, `EXECUTION_RUNNER_URL`, `EXECUTION_RUNNER_TOKEN`, optional `AAKAAR_MAX_GENERATIONS_PER_HOUR`.
- **Studio (Vercel env):** `NEXT_PUBLIC_API_URL` = Worker URL.

## Deploy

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
- No auth yet: the Worker applies a global hourly generation cap. Add per-user limits with Better Auth.
- Generations must finish within the runner's 300s function limit (typical: 90–220s).
- Artifacts are stored as base64 rows in `stored_objects` (fine for small static sites).
