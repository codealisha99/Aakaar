# Aakaar Architecture

## Component Boundaries

1. **Control Plane (`apps/studio`, `apps/api`)**
   - `apps/studio` (Next.js) never receives OpenRouter API keys or sandbox credentials.
   - `apps/api` (Hono on Cloudflare Workers) validates requests with Zod, persists records in PostgreSQL, and dispatches generation jobs to the workflow runtime. It does not expose administrative sandbox endpoints.

2. **Workflow & Persistence (`packages/workflow`, `packages/database`)**
   - `GenerationWorkflowRunner` coordinates sequential steps: state loading, Orchestrator planning, Designer execution, Builder execution, QA execution, and bounded repair (maximum 2 repair attempts).
   - PostgreSQL (`@aakaar/database`) is the source of truth for projects, generations, tasks, task results, agent runs, design specifications, QA reports, sandbox sessions, and file artifacts.

3. **Agent & AI Layer (`packages/agents`, `packages/ai`)**
   - `BaseAgent` wraps Vercel AI SDK's `generateText` tool loop and `Output.object` Zod validation.
   - `@aakaar/ai` configures OpenRouter (`https://openrouter.ai/api/v1`) with per-agent model IDs, token limits, and normalized provider error handling.

4. **Tool Registry & Sandbox (`packages/tools`, `packages/sandbox`)**
   - `ToolRegistry` enforces least-privilege permissions at execution time and records secret-redacted audit logs.
   - `SandboxManager` delegates container lifecycle to a `SandboxProvider` (`DockerSandboxProvider` locally). Cloudflare Workers must call a hosted sandbox service via this interface rather than running containers or generated code locally.

## Request Flow

```text
Client -> POST /generations (Hono API)
  -> Create Project & Generation in PostgreSQL (status: pending)
  -> Return 202 { generationId }
  -> Workflow:
       1. Load Project State
       2. Orchestrator plans next step (status: planning)
       3. Designer creates DesignSpecification (status: designing)
       4. Builder writes code, builds, starts preview in Docker (status: building)
       5. QA tests live preview with Playwright (status: testing)
       6. Orchestrator evaluates QA Report:
          - Passed -> status: completed
          - Failed & repairAttempts < 2 -> Builder repair (status: repairing) -> QA
          - Failed & repairAttempts >= 2 -> status: failed
```
