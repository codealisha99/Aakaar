# Aakaar

Aakaar is an AI-native website generation platform that translates structured business context into bespoke websites: designing specifications, generating code inside an isolated sandbox, verifying rendered output with Playwright browser automation, and producing a preview URL.

## Current Implementation Scope

This repository establishes the **agentic AI foundation, tool registry, isolated Docker sandbox, workflow runtime, database schema, and API skeleton**:

- **Four distinct LLM-powered agents** built on the Vercel AI SDK (`BaseAgent`): Orchestrator, Designer, Builder, and QA.
- **OpenRouter integration** with per-agent model configuration and strict API key validation.
- **Least-privilege Tool Registry** with Zod validation, runtime permission enforcement, and secret-redacted audit logging.
- **Local Docker Sandbox** behind a provider-independent `SandboxProvider` interface, with path traversal protection, command allowlisting, dependency allowlisting, and resource limits.
- **Workflow & Persistence** using Cloudflare Workflows abstractions + Neon PostgreSQL (Drizzle ORM) + an in-memory repository for isolated unit testing.
- **Hono API** (`POST /generations`, `GET /generations/:id`, `/status`, `/agents`, `/tasks`) and a minimal **Next.js Studio** frontend.
- **Sample Bakery** runnable example (`examples/sample-generation`).

> **Note:** The customer-facing questionnaire, visual editor, and production publishing platform are intentionally out of scope for this foundation.

## Technology Stack

- **Language:** TypeScript (strict mode)
- **Monorepo:** pnpm workspaces + Turborepo
- **Frontend:** Next.js 15 (`apps/studio`, Vercel target)
- **Backend API:** Hono on Cloudflare Workers (`apps/api`)
- **Agent Framework:** Vercel AI SDK (`ai`)
- **Model Provider:** OpenRouter (`@ai-sdk/openai-compatible`)
- **Workflows:** Cloudflare Workflows (`packages/workflow`)
- **Database:** Neon PostgreSQL + Drizzle ORM (`packages/database`)
- **Validation:** Zod (`packages/shared`)
- **Local Sandbox:** Docker (`packages/sandbox`)
- **Browser QA:** Playwright (`packages/tools`)

## Project Structure

```text
aakaar/
├── apps/
│   ├── studio/          # Next.js 15 control-plane UI
│   └── api/             # Hono + Cloudflare Worker API
├── packages/
│   ├── agents/          # BaseAgent, Orchestrator, Designer, Builder, QA
│   ├── ai/              # OpenRouter client & per-agent model config
│   ├── tools/           # Central ToolRegistry & domain tools
│   ├── sandbox/         # SandboxProvider, DockerSandboxProvider, FS, Terminal, Build, Preview
│   ├── workflow/        # GenerationWorkflowRunner & Cloudflare Workflow boundary
│   ├── database/        # Drizzle schema, SQL migrations, Neon & InMemory repositories
│   └── shared/          # Zod schemas, error hierarchy, constants, logger, R2 adapter
├── infrastructure/
│   └── docker/          # Hardened non-root sandbox Dockerfile
├── examples/
│   └── sample-generation/ # Sample Bakery end-to-end demonstration
├── tests/
│   ├── unit/            # Isolated unit tests (no API key or DB required)
│   └── integration/     # Docker sandbox integration test
└── docs/                # Architecture, Agents, Sandbox, Tool Registry, Implementation Report
```

## Prerequisites

- **Node.js** >= 20
- **pnpm** >= 9
- **Docker** (Docker Desktop or Docker Engine) for local sandbox execution
- **OpenRouter API Key** (optional for unit tests or simulation mode; required for live LLM calls)
- **Neon PostgreSQL URL** (optional for unit tests; required for persistent PostgreSQL storage)

## Installation & Environment Setup

```bash
pnpm install
cp .env.example .env
```

Edit `.env` and set `OPENROUTER_API_KEY` (and `DATABASE_URL` if using Neon PostgreSQL).

To apply database migrations to Neon PostgreSQL:

```bash
pnpm db:migrate
```

## Running the Applications

- **Build all packages:** `pnpm build`
- **Typecheck all packages:** `pnpm typecheck`
- **Run API (local Node dev server):** `pnpm dev:api`
- **Run Studio (Next.js):** `pnpm dev:studio`

## Starting Docker & Running the Sample Bakery Example

Ensure Docker Desktop / Docker Engine is running (`docker info`), then run:

```bash
pnpm example:bakery
```

- If `OPENROUTER_API_KEY` is set, it runs **live** with OpenRouter + Docker + Playwright.
- If `OPENROUTER_API_KEY` is unset, it runs in **`[SIMULATION MODE — Mocked LLM]`** while still executing real tools and the real Docker sandbox.

## Running Tests

- **Unit tests** (no OpenRouter key, Docker, or DB required):
  ```bash
  pnpm test:unit
  ```
- **Integration tests** (requires running Docker daemon):
  ```bash
  pnpm test:integration
  ```

## Known Limitations & Security Considerations

- Local Docker sandboxes use `--network=bridge` with `127.0.0.1` ephemeral port binding when previewing so Playwright on the host can reach the generated server. Production deployments must replace `DockerSandboxProvider` with a hosted isolated sandbox service; Cloudflare Workers never execute generated code directly.
- See [docs/SANDBOX.md](docs/SANDBOX.md) and [docs/IMPLEMENTATION_REPORT.md](docs/IMPLEMENTATION_REPORT.md) for full details.
