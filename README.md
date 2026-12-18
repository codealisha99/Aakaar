# Aakaar

**From a business idea to a bespoke website.**

Aakaar is an AI-native website generation platform designed for non-technical business owners. Instead of writing technical prompts or manually arranging components in a template builder, a business owner answers 10 plain-language discovery questions about their business, products, story, and visual preferences. Aakaar preserves those answers in a structured `BusinessSpecification` and executes a coordinated four-agent AI workflow (`Orchestrator`, `Designer`, `Builder`, `QA`) inside an isolated Docker sandbox, followed by automated Playwright and `axe-core` browser verification.

---

## Table of Contents

1. [Project Introduction](#1-project-introduction)
2. [Product Workflow: How Aakaar Works](#2-product-workflow-how-aakaar-works)
3. [System Architecture](#3-system-architecture)
4. [Technology Stack: What We Use and Why](#4-technology-stack-what-we-use-and-why)
5. [AI Agent Architecture](#5-ai-agent-architecture)
6. [Tool Registry and Agent Capabilities](#6-tool-registry-and-agent-capabilities)
7. [Website Generation and Sandbox Architecture](#7-website-generation-and-sandbox-architecture)
8. [Browser Automation and Quality Assurance](#8-browser-automation-and-quality-assurance)
9. [Database Architecture and Data Flow](#9-database-architecture-and-data-flow)
10. [API Architecture](#10-api-architecture)
11. [Architectural Decisions and Engineering Trade-offs](#11-architectural-decisions-and-engineering-trade-offs)
12. [Cost Governance and Reliability](#12-cost-governance-and-reliability)
13. [Repository Structure](#13-repository-structure)
14. [Installation and Local Setup](#14-installation-and-local-setup)
15. [Running Tests](#15-running-tests)
16. [Application Limitations and Current Scope](#16-application-limitations-and-current-scope)
17. [Deployment Architecture](#17-deployment-architecture)
18. [End-to-End Demonstration Guide](#18-end-to-end-demonstration-guide)
19. [Troubleshooting](#19-troubleshooting)
20. [Future Roadmap](#20-future-roadmap)
21. [Conclusion](#21-conclusion)

---

## 1. Project Introduction

### What is Aakaar?

Aakaar is a full-stack TypeScript monorepo that turns structured business context into a working, multi-page website without requiring the customer to know HTML, CSS, React, prompt engineering, or server infrastructure.

### The Problem Aakaar Solves

Non-technical business owners (local bakeries, clinics, studios, service providers) face two common failure modes when creating a website:

- **Traditional template builders** force owners to make dozens of layout, spacing, and copywriting decisions upfront before they have a coherent site.
- **Single-prompt AI chat generators** expect technical prompt engineering, often invent fake business facts (wrong hours, fabricated prices), and produce unverified HTML that may break on mobile viewports or fail accessibility checks.

### Target Audience & Product Philosophy

- **Customer (`/`, `/discover`):** Non-technical business owners who describe their business naturally in their own words. Aakaar never silently rewrites or fabricates missing identity fields; unconfirmed details are surfaced explicitly before generation.
- **Developer / Evaluator (`/studio`, `/generations/[id]`):** Engineers and reviewers who need full observability into every LLM step, tool invocation, workflow transition, sandbox session, and browser QA report.

**Core principle:** *Agentic in reasoning, deterministic in execution.* Reasoning and design decisions are delegated to bounded LLM agents, while file safety, command allowlisting, builds, browser verification, and budget enforcement are deterministic TypeScript code.

---

## 2. Product Workflow: How Aakaar Works

Aakaar separates the **customer discovery experience** (`/` and `/discover`) from the **operator control plane** (`/studio` and `/generations/[id]`), while connecting both to the same generation backend (`POST /generations`).

```mermaid
flowchart TD
  A["1. Landing Page (/)<br/>Editorial intro & GSAP reveal"] --> B["2. Discovery (/discover)<br/>10 one-question-per-screen prompts"]
  B --> C["3. Voice / File Staging (Prototype)<br/>Web Speech API + local File preview"]
  C --> D["4. Normalization & Confirmation<br/>normalizeToBusinessSpecification()"]
  D --> E["5. Submit Generation<br/>POST /generations (simulation or live)"]
  E --> F["6. OrchestratorAgent<br/>Plans & delegates tasks"]
  F --> G["7. DesignerAgent<br/>Produces DesignSpecification"]
  G --> H["8. BuilderAgent<br/>Writes files & builds in Docker"]
  H --> I["9. QAAgent + Playwright + axe-core<br/>Renders & tests in Chromium"]
  I -->|QA Failed & repairs < 2| F
  I -->|QA Passed| J["10. Preview & Artifacts<br/>/generations/[id] Inspector + ZIP"]
```

### Stage-by-Stage Data Flow

| Stage | Status | Input → Output |
|---|---|---|
| 1. Landing Page (`/`) | **Implemented** | Entry point (`LandingExperience`) navigating to `/discover` and `/studio`. |
| 2. Business Discovery (`/discover`) | **Implemented** | 10 structured questions (`DISCOVERY_QUESTIONS`) collecting text, multi-selects, offerings, contact details, links, and local files. |
| 3. Voice & File Panels | **Prototype** | Browser Web Speech API (`VoiceRecorderPanel`) + client-side `File` validation (`MaterialUploadPanel`). Not persisted to server. |
| 4. `BusinessSpecification` Mapping | **Implemented** | `normalizeToBusinessSpecification()` validates against `BusinessSpecificationSchema` with explicit identity confirmation (`businessName`, `industry`, `brandTone`). |
| 5. Generation Request (`POST /generations`) | **Implemented** | Creates `Project` + `Generation` records and starts `GenerationWorkflowRunner` asynchronously. |
| 6. Orchestration | **Implemented** | `OrchestratorAgent` plans initial delegation and repair routing (max 2 repairs). |
| 7. Design Specification | **Implemented** | `DesignerAgent` creates a `DesignSpecification` (palette, typography, layout, pages, sections) validated by Zod and design-compliance checks. |
| 8. Website Implementation & Build | **Implemented** | `BuilderAgent` writes website source files into an isolated `DockerSandboxProvider` container and runs `run_build`. |
| 9. Browser QA | **Implemented** | `QAAgent` + `PlaywrightBrowserController` runs multi-viewport checks, console/network checks, functional clicks/forms, screenshots, and `axe-core` audits. |
| 10. Preview & Inspector (`/generations/[id]`) | **Implemented** | Displays live/static preview, `AgentRun` telemetry, `ToolInvocation` logs, `WorkflowTransition` history, `QAReport`, and downloadable `.zip` archive. |

---

## 3. System Architecture

```mermaid
flowchart TB
  subgraph Client["Frontend Layer (apps/studio - Next.js 15 / React 19)"]
    Landing["/ (LandingExperience)"]
    Discover["/discover (QuestionnaireExperience)"]
    Studio["/studio (PromptSubmissionForm + List)"]
    Inspector["/generations/[id] (GenerationInspector)"]
  end

  subgraph API["API Layer (apps/api - Hono)"]
    NodeAPI["Node Dev Server (src/dev-server.ts :8787)"]
    WorkerAPI["Cloudflare Worker (src/index.ts)<br/>Health & Read routes; POST /generations -> 503"]
  end

  subgraph Orchestration["AI & Workflow Layer (packages/workflow, agents, ai, tools)"]
    Runner["GenerationWorkflowRunner"]
    Agents["Orchestrator · Designer · Builder · QA"]
    MES["ModelExecutionService + Cost Governance"]
    Registry["ToolRegistry & GenerationToolCoordinator"]
  end

  subgraph Persistence["Persistence Layer (packages/database)"]
    Repo["FileAakaarRepository (.aakaar-data/store.json)<br/>or PostgresAakaarRepository (Neon)"]
    Storage["FilesystemObjectStorageAdapter<br/>(.aakaar-artifacts/)"]
  end

  subgraph Execution["Execution Layer (packages/sandbox, tools)"]
    Docker["DockerSandboxProvider (node:20-alpine)"]
    Playwright["PlaywrightBrowserController + axe-core"]
  end

  Client -- "HTTP / JSON (NEXT_PUBLIC_API_URL)" --> NodeAPI
  NodeAPI --> Repo
  NodeAPI --> Storage
  NodeAPI --> Runner
  Runner --> Agents
  Agents --> MES
  Agents --> Registry
  Registry --> Docker
  Registry --> Playwright
  Runner --> Repo
  Runner --> Storage
```

### Logical vs. Deployment Architecture

- **Logical architecture:** The system is cleanly decoupled behind interfaces (`AakaarRepository`, `ObjectStorageAdapter`, `SandboxProvider`, `BrowserController`, `ModelProvider`, `WorkflowStepExecutor`).
- **Local Node deployment (`apps/api/src/dev-server.ts`):** Runs the full stack — API routes, `GenerationWorkflowRunner`, `DockerSandboxProvider`, `PlaywrightBrowserController`, and either `FileAakaarRepository` or Neon `PostgresAakaarRepository`.
- **Cloudflare Worker foundation (`apps/api/src/index.ts`):** Uses `@aakaar/database/worker` (Neon HTTP driver with zero `node:fs` imports) for `/health`, `/ready`, and read routes, and **explicitly returns `503 WORKFLOW_UNAVAILABLE` on `POST /generations`** because Docker containers and local Chromium cannot execute inside a Cloudflare Worker.

---

## 4. Technology Stack: What We Use and Why

| Technology | Purpose in Aakaar | Why We Chose It | Where It Is Used |
|---|---|---|---|
| **TypeScript (`^5.7.2`)** | Strict static typing across all apps and packages | Prevents contract drift between frontend forms, API payloads, agent outputs, and DB rows | Entire monorepo |
| **Node.js (`>=20.0.0`)** | Server runtime for API, migrations, tests, and tooling | Native ESM support, modern Web Crypto, and Docker/Playwright process control | `apps/api`, `packages/*` |
| **pnpm (`12.4.2`) + Turborepo (`^2.3.3`)** | Workspace dependency management and task orchestration | Fast disk-efficient linking of `workspace:*` packages and parallel builds | Root `package.json`, `pnpm-workspace.yaml`, `turbo.json` |
| **Next.js (`^15.1.3`) + React (`^19.0.0`)** | Web frontend for discovery, studio, and generation inspection | App Router SSR/client split, file-based routing, and clean API integration | `apps/studio` |
| **GSAP (`^3.15.1`)** | Coordinated UI entrance and question-transition animations | Timeline precision without React render overhead, with `prefers-reduced-motion` support | `apps/studio/src/lib/motion.ts`, `LandingExperience`, `QuestionnaireExperience` |
| **Hono (`^4.6.14`) + `@hono/node-server`** | HTTP API router for generations, previews, and sandbox control | Lightweight Web-standard Fetch API router usable in both Node.js and Cloudflare Workers | `apps/api` |
| **Vercel AI SDK (`ai@^4.1.45`)** | Unified `generateText`, structured JSON output, and tool-loop execution | Provider-neutral interface supporting both live models and `MockLanguageModelV1` | `packages/ai`, `packages/agents`, `packages/tools` |
| **OpenRouter (`@ai-sdk/openai-compatible`)** | LLM gateway targeting `deepseek/deepseek-v4.1-flash-1214` | Low-cost parallel tool-calling model access plus `provider.max_price` routing | `packages/ai/src/openrouter.ts`, `model-config.ts` |
| **Zod (`^3.24.1`)** | Runtime schema validation for specs, tools, API requests, and LLM outputs | Ensures malformed LLM JSON or tool arguments fail fast before side effects | `packages/shared`, `packages/tools`, `apps/api` |
| **Drizzle ORM (`^0.38.3`) + `@neondatabase/serverless`** | PostgreSQL schema, typed queries, and Worker-safe HTTP driver | SQL-first schema with zero binary native dependencies in Workers | `packages/database` |
| **Docker (`node:20-alpine`)** | Isolated container runtime for generated websites | Prevents generated code or `npm` scripts from accessing host filesystem or secrets | `packages/sandbox`, `infrastructure/docker/Dockerfile.sandbox` |
| **Playwright (`^1.49.1`) + `axe-core` (`^4.14.1`)** | Automated headless Chromium QA and WCAG accessibility scanning | Verifies rendered DOM, responsive viewports, console errors, and a11y violations | `packages/tools/src/browser` |
| **Vitest (`^2.1.8`)** | Unit and integration test runner | Fast TypeScript test execution with path aliases for workspace packages | `tests/unit`, `tests/integration` |
| **Wrangler (`^4.174.0`)** | Cloudflare Worker bundler and local dev CLI | Verifies Worker bundle compatibility and zero `node:fs` leakage | `apps/api/wrangler.toml`, `apps/api/package.json` |

---

## 5. AI Agent Architecture

Rather than sending one monolithic prompt to a single LLM, Aakaar decomposes website creation into four specialized roles extending `BaseAgent` ([packages/agents/src/core/base-agent.ts](file:///Users/alisha/Desktop/Aakaar/packages/agents/src/core/base-agent.ts)). Each role receives only its own system prompt, structured output schema, and least-privilege tool subset.

```mermaid
sequenceDiagram
  participant WF as GenerationWorkflowRunner
  participant Orch as OrchestratorAgent
  participant Des as DesignerAgent
  participant Bld as BuilderAgent
  participant QA as QAAgent

  WF->>Orch: Plan initial step (BusinessSpec)
  Orch-->>WF: delegate -> designer
  WF->>Des: Create DesignSpecification
  Des-->>WF: Validated DesignSpecification + compliance check
  WF->>Orch: Plan next step
  Orch-->>WF: delegate -> builder
  WF->>Bld: Implement & build in Docker sandbox
  Bld-->>WF: BuilderOutput (files + previewUrl)
  WF->>QA: Verify previewUrl with Playwright + axe-core
  QA-->>WF: QAReport (passed / failed + issues)
  alt QA Failed and repairAttempts < 2
    WF->>Orch: Plan repair
    Orch-->>WF: repair -> builder
    WF->>Bld: Fix reported QA issues
    WF->>QA: Re-verify rendered site
  end
```

### The Four Agents

1. **Orchestrator (`packages/agents/src/orchestrator/index.ts`):**
   - **Responsibility:** Evaluates `BusinessSpecification`, current workflow state, and `QAReport` results to decide whether to delegate to `designer`, `builder`, `qa`, trigger a repair (`repairAttempts <= 2`), or mark generation complete/failed.
   - **Output:** Structured `OrchestratorDecision` (`delegate`, `repair`, `complete`, `fail`).
2. **Designer (`packages/agents/src/designer/index.ts`):**
   - **Responsibility:** Translates `BusinessSpecification` into a structured `DesignSpecification` (brand palette, typography pairing, layout system, page routes, section hierarchy, and design tokens).
   - **Compliance Gate:** Deterministic `validateDesignCompliance()` in `packages/workflow/src/design-compliance.ts` checks that the design covers requested pages/sections before building begins.
3. **Builder (`packages/agents/src/builder/index.ts`):**
   - **Responsibility:** Implements the website inside the isolated sandbox using filesystem, dependency, build, and preview tools, producing `BuilderOutput` with an `implementationManifest`.
   - **Safety:** Every file write is confined to the sandbox workspace and build scripts are checked against fake-build heuristics.
4. **QA (`packages/agents/src/qa/index.ts`):**
   - **Responsibility:** Runs real browser verification against the preview server via `PlaywrightBrowserController` and summarizes defects into a `QAReport`.
   - **Authoritative Verification:** Even in `simulation` mode, `GenerationWorkflowRunner` executes real Playwright + `axe-core` browser QA when a preview URL is running so QA cannot be faked by mocked LLM text.

### Model Execution, Structured Outputs & Retries

- **Centralized Execution (`ModelExecutionService` in [packages/ai/src/model-execution-service.ts](file:///Users/alisha/Desktop/Aakaar/packages/ai/src/model-execution-service.ts)):** All `generateText` calls route through `ModelExecutionService`, which disables hidden AI SDK retries (`maxRetries: 0`) and enforces Aakaar's own bounded retry policy (max `1` automatic retry for transient errors) under a single absolute deadline (`120_000 ms` default per agent).
- **Provider Abstraction:** `ModelProvider` decouples agents from OpenRouter (`createOpenRouterClient` in [packages/ai/src/openrouter.ts](file:///Users/alisha/Desktop/Aakaar/packages/ai/src/openrouter.ts)). In `simulation` mode, `createSimulationModelsForSpec` supplies deterministic `MockLanguageModelV1` instances.

---

## 6. Tool Registry and Agent Capabilities

Agents never call Node.js APIs directly; they invoke Zod-validated tools registered in `ToolRegistry` ([packages/tools/src/registry/index.ts](file:///Users/alisha/Desktop/Aakaar/packages/tools/src/registry/index.ts)).

### Tool Categories

| Category | Registered Tools | Role Access |
|---|---|---|
| **Project & Workflow** (`packages/tools/src/project`) | `get_project_state`, `get_generation_status`, `create_task`, `get_task_status`, `list_tasks`, `delegate_to_designer`, `delegate_to_builder`, `delegate_to_qa`, `get_agent_result`, `request_repair`, `mark_generation_complete`, `mark_generation_failed`, `get_business_specification`, `get_project_assets`, `list_available_assets`, `read_asset_metadata`, `inspect_reference_metadata`, `save_design_specification` | Scoped per role (e.g. only `orchestrator` delegates/creates tasks; only `designer` saves design specs) |
| **Filesystem** (`packages/tools/src/filesystem`) | `list_files`, `read_file`, `create_directory`, `write_file`, `edit_file`, `delete_file`, `inspect_project_structure`, `read_project_file` | `builder` writes/edits; `qa`/`orchestrator`/`designer` read-only where permitted |
| **Sandbox & Preview** (`packages/tools/src/sandbox`) | `run_approved_command`, `install_approved_dependencies`, `run_build`, `get_build_result`, `get_sandbox_status`, `publish_preview`, `inspect_preview` | `builder` builds & publishes; `qa` inspects preview |
| **Browser QA** (`packages/tools/src/browser`) | `open_browser`, `navigate_browser`, `take_screenshot`, `inspect_console`, `inspect_page`, `run_playwright_test`, `check_responsive_viewport`, `create_qa_report` | `qa` only |

### Execution Safety (`GenerationToolCoordinator`)

- **Least-privilege enforcement:** `ToolRegistry` verifies `allowedRoles` before execution and throws `PermissionDeniedError` otherwise.
- **Concurrency control:** Independent read-only tool calls can run in parallel, while conflicting file writes on the same normalized path (e.g. `./index.html` and `index.html`) are serialized and build/QA tools act as barriers.
- **Loop & size guards:** `DEFAULT_LIMITS` caps tool executions at `32` per run, detects repeated identical calls (`MAX_IDENTICAL_TOOL_CALLS: 2`), truncates tool output at `16,000` chars, and redacts secrets before persisting `ToolInvocationRecord` entries.

---

## 7. Website Generation and Sandbox Architecture

Generated website code is untrusted output from an LLM. Executing it directly in the API process would expose `.env` secrets and the host filesystem. Instead, `SandboxManager` ([packages/sandbox/src/core/manager.ts](file:///Users/alisha/Desktop/Aakaar/packages/sandbox/src/core/manager.ts)) delegates to `DockerSandboxProvider` ([packages/sandbox/src/docker/index.ts](file:///Users/alisha/Desktop/Aakaar/packages/sandbox/src/docker/index.ts)).

```mermaid
sequenceDiagram
  participant API as Node API / Workflow
  participant SM as SandboxManager
  participant Docker as Docker Container (node:20-alpine)
  participant Preview as Preview Server (127.0.0.1:ephemeral)
  participant Store as ArtifactPersistenceService

  API->>SM: createSandbox(generationId)
  SM->>Docker: docker run (non-root user 10001, mem/cpu caps)
  API->>Docker: write_file / edit_file (path-traversal guarded)
  API->>Docker: install_approved_dependencies + run_build
  Docker-->>API: BuildValidationReport
  API->>Docker: publish_preview -> start static/dev server
  Docker-->>Preview: Listen on container port -> 127.0.0.1 host port
  API->>Store: Persist logs, screenshots, workspace files
  alt retainSandboxOnSuccess = false or failure
    API->>SM: destroySandbox(generationId)
  end
```

### Security Boundaries & Limitations

- **Container hardening:** Non-root user (`10001:10001` in `Dockerfile.sandbox`), memory (`512 MB`) and CPU (`1.0`) caps, command allowlist (`APPROVED_SANDBOX_COMMANDS` in `packages/shared/src/constants/index.ts`), and path-traversal rejection (`PathTraversalError`).
- **Preview networking trade-off:** Local Docker sandboxes bind `127.0.0.1:<ephemeralPort>` with bridge networking during preview so host Playwright can inspect the running app. Production deployments must replace `DockerSandboxProvider` with a remote isolated sandbox service.

---

## 8. Browser Automation and Quality Assurance

Generating files that compile is not enough — a site can build cleanly while having broken navigation, horizontal overflow on mobile, runtime JS exceptions, or missing `alt` attributes. `PlaywrightBrowserController` ([packages/tools/src/browser/index.ts](file:///Users/alisha/Desktop/Aakaar/packages/tools/src/browser/index.ts)) executes `runFullBrowserQA()` in a fresh `BrowserContext` per QA pass:

- **Headless Chromium launch:** Launches with `['--disable-gpu', '--no-sandbox']` (resolving Playwright Chromium or system Google Chrome) to prevent macOS headless screenshot protocol failures.
- **Responsive Viewports:** Tests `mobile` (`375x812`), `tablet` (`768x1024`), and `desktop` (`1440x900`) for horizontal overflow (`scrollWidth > clientWidth`) and captures full-page PNG screenshots.
- **Functional & Runtime Checks:** Verifies HTTP 200 responses, non-empty `<body>`, `<nav> a[href]` links, interactive button clicks, form presence/submission, console errors, `pageerror` exceptions, and broken images (`naturalWidth === 0`).
- **Accessibility (`axe-core`):** Injects `axe.min.js` and records WCAG violations by severity.
- **Repair Loop:** If `QAReport.status === 'failed'`, `GenerationWorkflowRunner` allows up to `2` repair iterations (`MAX_REPAIR_ATTEMPTS: 2`) and rejects no-op repairs if the Builder does not actually modify files.

---

## 9. Database Architecture and Data Flow

Aakaar uses Drizzle ORM ([packages/database/src/schema/index.ts](file:///Users/alisha/Desktop/Aakaar/packages/database/src/schema/index.ts)) with two repository implementations sharing the `AakaarRepository` interface:

1. **`PostgresAakaarRepository`:** Uses `@neondatabase/serverless` HTTP driver (`createNeonDb`) for Neon PostgreSQL.
2. **`FileAakaarRepository`:** Persists the same 11 collections to `.aakaar-data/store.json` for zero-dependency local development.

> **Important:** `FileAakaarRepository` is a single-process local JSON store meant for development/evaluation, not a drop-in replacement for PostgreSQL under concurrent multi-instance production traffic.

### Schema Relationships (11 Tables)

```mermaid
erDiagram
  projects ||--o{ generations : "has many"
  generations ||--o{ tasks : "plans"
  tasks ||--o{ task_results : "produces"
  generations ||--o{ task_results : "records"
  generations ||--o{ agent_runs : "executes"
  agent_runs ||--o{ tool_invocations : "invokes"
  generations ||--o{ tool_invocations : "audits"
  generations ||--o{ workflow_transitions : "logs"
  generations ||--o{ design_specifications : "stores"
  generations ||--o{ qa_reports : "verifies"
  generations ||--o{ sandbox_sessions : "provisions"
  generations ||--o{ file_artifacts : "persists"
```

| Table | Purpose |
|---|---|
| `projects` | Business name, optional `user_id`, and `business_spec` JSONB |
| `generations` | Generation lifecycle status, `execution_mode`, `repair_attempts`, `iteration_count`, `preview_url`, `error_message` |
| `tasks` | Planned agent tasks (`assigned_agent`, `depends_on`, `status`, `retry_count`) |
| `task_results` | Structured completion/failure output per task |
| `agent_runs` | Per-agent execution telemetry (`model_id`, tokens, `sdk_steps`, `tool_executions`, `retries`, `estimated_cost_usd`, `actual_cost_usd`, remaining budgets) |
| `tool_invocations` | Secret-redacted tool arguments, status (`success`/`error`/`denied`), duration, and output |
| `workflow_transitions` | Audit trail of `from_status -> to_status` transitions |
| `design_specifications` | Structured `DesignSpecification` JSONB produced by `DesignerAgent` |
| `qa_reports` | Playwright + `axe-core` pass/fail results, issues, and screenshot references |
| `sandbox_sessions` | Container ID, provider, workspace path, preview port/URL, and lifecycle status |
| `file_artifacts` | Metadata, checksum, category, and storage key for generated/captured artifacts |

### Migrations

Ordered SQL migrations live in `packages/database/src/migrations/` (`0001_initial.sql` through `0004_governance_and_ownership_foundation.sql`) and are executed by `runMigrations()` ([packages/database/src/migrator.ts](file:///Users/alisha/Desktop/Aakaar/packages/database/src/migrator.ts)) with `schema_migrations` SHA-256 checksum verification.

---

## 10. API Architecture

All routes are defined in [apps/api/src/app.ts](file:///Users/alisha/Desktop/Aakaar/apps/api/src/app.ts).

| Method | Route | Purpose | Request / Response Notes |
|---|---|---|---|
| `GET` | `/health` | Liveness check | Returns `{ status: 'ok', service: 'aakaar-api' }` (Worker also reports binding flags) |
| `GET` | `/ready` | Worker readiness *(Worker only)* | Checks required env bindings and runs `SELECT` via `listGenerations()`; returns `503` if misconfigured/unreachable |
| `GET` | `/generations` | List generations | Returns `{ generations: [...] }` sorted newest-first with project name, mode, and `agentRunCount` |
| `POST` | `/generations` | Create & start generation | Validates `CreateGenerationRequestSchema` (`400` on invalid, `503` if workflow unavailable); returns `202` `{ generationId, projectId, status }` |
| `GET` | `/generations/:id` | Basic generation state | Returns generation, project, designSpec, qaReport, and sandboxSession (`404` if missing) |
| `GET` | `/generations/:id/status` | Compact status poll | Returns `{ id, status, executionStatus, validationStatus, repairAttempts, iterationCount, previewUrl, errorMessage }` |
| `GET` | `/generations/:id/agents` | Agent run history | Returns `{ generationId, agentRuns }` |
| `GET` | `/generations/:id/tasks` | Task & result history | Returns `{ generationId, tasks, taskResults }` |
| `GET` | `/generations/:id/inspect` | Full inspector payload | Returns generation, project, agentRuns, toolInvocations, workflowTransitions, designSpec, qaReport, sandboxSession, and fileArtifacts |
| `GET` | `/generations/:id/artifact` | Read stored artifact | Query `?key=...`; streams artifact content with content-type (`400` if missing `key`, `404` if not found) |
| `GET` | `/generations/:id/preview` & `/preview/*` | Serve static preview | Serves persisted workspace HTML/CSS/JS assets directly from artifact storage |
| `GET` | `/generations/:id/archive` | Download `.zip` bundle | Builds an uncompressed ZIP archive of workspace artifacts via `buildZipArchive` |
| `POST` | `/generations/:id/sandbox/stop` | Stop sandbox container | Stops preview/container (`501` if `sandboxManager` unavailable) |
| `POST` | `/generations/:id/sandbox/restart` | Restart sandbox preview | Restarts container preview and updates `previewUrl` |
| `DELETE` | `/generations/:id/sandbox` | Destroy sandbox | Destroys container and marks sandbox session `destroyed` |

### Node API vs. Cloudflare Worker API

- **Node API (`apps/api/src/dev-server.ts`):** Full local execution including `POST /generations` and sandbox lifecycle routes.
- **Cloudflare Worker (`apps/api/src/index.ts`):** Built and bundled via Wrangler (`pnpm --filter @aakaar/api build:worker`), supports `/health`, `/ready`, and read/inspection routes against Neon PostgreSQL, and **returns `503 WORKFLOW_UNAVAILABLE` on `POST /generations`** until remote sandbox execution and Cloudflare Workflows are connected.

---

## 11. Architectural Decisions and Engineering Trade-offs

| Decision | Problem Addressed | Benefits | Trade-offs |
|---|---|---|---|
| **Strict TypeScript Monorepo + Turborepo** | Sharing `BusinessSpecification`, `DesignSpecification`, and `QAReport` contracts across UI, API, agents, and DB | Compile-time safety and single source of truth | Requires building workspace packages (`pnpm build`) before running compiled outputs |
| **Next.js 15 for `apps/studio`** | Needed both SSR inspector pages and rich client interactivity (`/discover`) | Clean routing, React 19 support, easy Vercel deployment | Separate process from `apps/api` during local dev |
| **Hono for `apps/api`** | Needed a router that runs both on local Node.js and Cloudflare Workers | Web-standard `Request`/`Response`, tiny bundle, clean middleware | Worker target cannot yet run Docker/Playwright locally |
| **4-Agent Pipeline vs. Single Prompt** | Single prompts mix planning, styling, file I/O, and QA, causing drift and broken output | Role isolation, narrower tool permissions, structured intermediate specs | Higher orchestration complexity and multiple sequential model requests |
| **Vercel AI SDK + OpenRouter** | Avoid locking into one proprietary LLM API while supporting structured output and tool calls | Uniform `LanguageModelV1` abstraction (`MockLanguageModelV1` for simulation, OpenRouter for live) | Requires careful budget/step accounting around SDK tool loops |
| **Zod Contracts + ToolRegistry** | Unrestricted LLM tool/shell access is unsafe and brittle | Runtime argument validation, role allowlists, secret redaction | Adding a new capability requires defining a schema and registering a tool |
| **Docker Sandbox + Playwright QA** | Untrusted generated code can fail silently or leak host files | Container isolation plus real rendered DOM/a11y verification | Requires Docker Desktop and Chromium locally for new generations |
| **Drizzle ORM + Neon + Local JSON** | Evaluators need zero-setup local runs while production needs PostgreSQL | Instant local runs via `.aakaar-data/store.json`; SQL migrations ready for Neon | `FileAakaarRepository` is not suitable for multi-instance concurrent production |
| **Full Observability + Cost Governance** | Agent loops can fail silently or burn credits rapidly | Every step, tool call, transition, and dollar reservation is auditable | Adds complexity across `GenerationBudgetTracker` and `DevelopmentSpendingTracker` |

---

## 12. Cost Governance and Reliability

Implemented in [packages/ai/src/cost-governance.ts](file:///Users/alisha/Desktop/Aakaar/packages/ai/src/cost-governance.ts) and [packages/shared/src/constants/index.ts](file:///Users/alisha/Desktop/Aakaar/packages/shared/src/constants/index.ts):

- **Request Ceilings:** Maximum `12` model requests per generation (`MAX_MODEL_REQUESTS_PER_GENERATION`), partitioned across `orchestrator: 2`, `designer: 2`, `builder: 6`, `qa: 3` (shared global cap of 12), plus max `1` automatic retry and max `2` workflow repairs.
- **Monetary Budgets:** `$0.25` per-generation ceiling (`PER_GENERATION_SPENDING_CEILING_USD`) and `$1.00` persistent development-wide ceiling (`DEVELOPMENT_SPENDING_CEILING_USD`) stored in `.aakaar-data/development-spending.json` with cross-process lock coordination and stale-PID crash recovery.
- **Atomic Reserve-Then-Reconcile:** Before dispatching a model call, `GenerationBudgetTracker` and `DevelopmentSpendingTracker` atomically reserve a conservative upper-bound request cost (using configured `maxTokens`, conservative input token estimation, and `MODEL_PRICING_REGISTRY`) and reconcile against actual reported/usage cost afterward.
- **OpenRouter Price Caps:** `createOpenRouterClient` injects `provider.max_price` (prompt & completion $/1M tokens) into Chat Completions payloads when configured in `dev-server.ts`.
- **Honest Limitation:** Because OpenRouter bills per actual token usage after completion, pre-dispatch reservations are conservative estimates rather than cryptographic hard caps on a single in-flight request; unknown model pricing fails closed.

---

## 13. Repository Structure

```text
Aakaar/
├── apps/
│   ├── studio/              # Next.js 15 frontend (/, /discover, /studio, /generations/[id])
│   └── api/                 # Hono API (src/dev-server.ts for Node, src/index.ts for Worker)
├── packages/
│   ├── agents/              # BaseAgent, OrchestratorAgent, DesignerAgent, BuilderAgent, QAAgent
│   ├── ai/                  # ModelExecutionService, OpenRouter client, model-config, cost-governance
│   ├── database/            # Drizzle schema, SQL migrations (0001-0004), migrator, Neon & File repos
│   ├── sandbox/             # SandboxProvider, SandboxManager, DockerSandboxProvider, build/preview
│   ├── shared/              # Zod schemas, constants/limits, error hierarchy, secret redaction
│   ├── tools/               # ToolRegistry, GenerationToolCoordinator, project/fs/sandbox/browser tools
│   └── workflow/            # GenerationWorkflowRunner, design compliance, artifact persistence
├── examples/
│   └── sample-generation/   # Standalone Sample Bakery workflow runner (simulation mode)
├── infrastructure/
│   └── docker/              # Hardened non-root Dockerfile.sandbox
├── tests/
│   ├── unit/                # 18 Vitest unit test files
│   └── integration/         # Docker sandbox & Postgres repository integration tests
├── .aakaar-data/            # Local FileAakaarRepository store.json & development-spending.json
├── .aakaar-artifacts/       # Local persisted logs, screenshots, and workspace artifacts
└── .env.example             # Documented environment variable template
```

---

## 14. Installation and Local Setup

### Prerequisites

| Software | Version | Requirement |
|---|---|---|
| **Node.js** | `>= 20.0.0` (tested on `v24.19.0`) | **Mandatory** |
| **pnpm** | `>= 9.0.0` (`12.4.2` configured) | **Mandatory** |
| **Docker Desktop / Engine** | Current | **Optional** — required only to run new generations (`POST /generations` or `pnpm example:bakery`); **not** required to browse `/`, `/discover`, `/studio`, or inspect existing generations |
| **OpenRouter API Key** | — | **Optional** — required only for `live` LLM mode; `simulation` mode needs no API key |
| **Neon PostgreSQL URL** | — | **Optional** — local JSON storage (`.aakaar-data/store.json`) works automatically without Postgres |

### Step 1: Clone the Repository

```bash
git clone https://github.com/codealisha99/Aakaar.git
cd Aakaar
```

### Step 2: Install Dependencies

```bash
pnpm install
```

### Step 3: Configure Environment Variables

```bash
cp .env.example .env
```

- Root `.env` is loaded automatically by `apps/api/src/dev-server.ts`, `packages/database/src/migrate.ts`, and `examples/sample-generation/src/run-sample-bakery.ts` via `loadRootEnv()`.
- **Simulation mode (zero API credits):** Works out of the box without editing `OPENROUTER_API_KEY` or `DATABASE_URL`.
- **Live OpenRouter mode:** Set `OPENROUTER_API_KEY=sk-or-v1-...` in `.env`.
- **Optional Neon PostgreSQL:** Set `DATABASE_URL=postgresql://...` in `.env` and run `pnpm db:migrate`.

### Step 4: Build the Project

Workspace packages compile to `dist/` and Next.js compiles `apps/studio`:

```bash
pnpm -r build
```

*(You can also run `pnpm build` via Turborepo when `turbo` has standard user home permissions.)*

### Step 5: Start the Backend

In **Terminal 1**:

```bash
pnpm dev:api
```

Expected output: `Aakaar API listening on http://localhost:8787`. Verify health:

```bash
curl http://localhost:8787/health
# {"status":"ok","service":"aakaar-api"}
```

### Step 6: Start the Frontend

In **Terminal 2**:

```bash
pnpm dev:studio
```

Open `http://localhost:3000/` in your browser (or pass `-p 3001` via `pnpm --filter @aakaar/studio exec next dev -p 3001` if port `3000` is occupied).

### Step 7: Verify the Application

- **Landing (`/`):** Renders brand hero and enters `/discover`.
- **Discovery (`/discover`):** Navigate all 10 questions, confirm business name/industry, and verify the **Generate My Website** CTA.
- **Studio (`/studio`):** Lists recent generations from `GET /generations` and includes **Load Morrow & Crumb Fixture**.
- **Inspector (`/generations/[id]`):** Click any existing generation to inspect agent runs, tool calls, transitions, artifacts, and static preview.

### Step 8: Run a New Generation

Ensure **Docker Desktop** is running (`docker info` succeeds), then submit from `/discover` or `/studio` using **Simulation** mode (0 OpenRouter credits) or **Live** mode (requires `OPENROUTER_API_KEY`), or run:

```bash
pnpm example:bakery
```

---

## 15. Running Tests

| Check | Command | Latest Verified Result | Notes |
|---|---|---|---|
| **Unit tests** | `pnpm test:unit` | **18 files passed, 113 tests passed** (`0` failed) | Two test files (`generation-pipeline.test.ts`, `post-audit-milestone.test.ts`) launch headless Chromium against `127.0.0.1` and require local loopback socket access + Chrome/Playwright Chromium |
| **Typecheck** | `pnpm -r typecheck` | **Passed** (exit `0` across all 9 packages/apps) | Run after `pnpm -r build` so package `dist/` declarations are up to date |
| **Build** | `pnpm -r build` | **Passed** (exit `0`, including Next.js production build) | Builds all workspace packages and `apps/studio` |
| **Integration tests** | `pnpm test:integration` | Not run in sandbox | Requires a running Docker daemon (and `DATABASE_URL` for `postgres-repository.integration.test.ts`) |

---

## 16. Application Limitations and Current Scope

### Current Prototype Limitations
- **Discovery autosave:** Uses `InMemoryQuestionnairePersistenceAdapter` (`"In-memory session · Not saved to server"`); refreshing `/discover` clears unsaved answers.
- **Voice transcription:** `VoiceRecorderPanel` uses the browser Web Speech API (`SpeechRecognition`) behind `TranscriptionService`; no ElevenLabs or server-side transcription API is connected.
- **File uploads:** `MaterialUploadPanel` performs client-side validation and object-URL previews only; files are not uploaded to remote storage.

### Infrastructure Limitations
- **Docker dependency for live generation:** Running new generations (`POST /generations`) requires a local Docker daemon (`DockerSandboxProvider`). Inspecting already-recorded generations works without Docker.
- **Cloudflare Worker (`apps/api/src/index.ts`):** Cannot run Docker or Playwright; `POST /generations` returns `503 WORKFLOW_UNAVAILABLE`.

### Features Not Yet Implemented
- **Authentication & multi-user ownership:** Better Auth is not integrated yet (`projects.user_id` and `generations.user_id` are schema preparation only).
- **Cloudflare R2:** Not installed, configured, or bound anywhere in the codebase.
- **Hosted remote sandbox & Cloudflare Workflows:** Not implemented yet.

---

## 17. Deployment Architecture

- **Local Development / Assignment Evaluation (Fully Operational):** Run `pnpm dev:api` + `pnpm dev:studio` locally with `.aakaar-data/store.json` (or Neon PostgreSQL) and Docker Desktop.
- **Frontend Hosting:** `apps/studio` is a standard Next.js 15 app deployable to Vercel with `NEXT_PUBLIC_API_URL` pointing to the API.
- **Backend Hosting Requirements:** Because `GenerationWorkflowRunner` requires Docker and Chromium/Playwright, `apps/api/src/dev-server.ts` must run on a Node.js + Docker-capable host (e.g., a VM) connected to Neon PostgreSQL, rather than a standalone Cloudflare Worker.
- **Cloudflare Worker Foundation:** `apps/api/wrangler.toml` and `apps/api/src/index.ts` build cleanly (`wrangler deploy --dry-run`) for health/read routes against Neon HTTP, but are not operational for generation execution.

---

## 18. End-to-End Demonstration Guide

1. **Open Landing Page:** Visit `http://localhost:3000/` and click **Start Building** to enter `/discover`.
2. **Complete Discovery (`/discover`):** Answer or skip through the 10 questions (business overview, unique value, audience, goals, offerings, story, contact info, materials, visual style, notes).
3. **Confirm & Submit:** On the completion screen, confirm **Business name** and **Industry**, keep **Simulation** selected (or choose **Live** with `OPENROUTER_API_KEY`), and click **Generate My Website** *(requires Docker Desktop running)*.
4. **Alternative (No-Docker Inspection):** Open `http://localhost:3000/studio` to browse existing generations in `.aakaar-data/store.json`, or use **Load Morrow & Crumb Fixture** when Docker is running.
5. **Inspect Output (`/generations/[id]`):** Review **Agent Runs** (token/cost telemetry), **Tool Invocations**, **Workflow Transitions**, **QA Report**, **File Artifacts**, and **Preview**.

---

## 19. Troubleshooting

- **Node version mismatch:** Ensure `node -v` reports `>= 20.0.0`.
- **pnpm missing or wrong version:** Run `corepack enable` or `npm install -g pnpm@12.4.2`.
- **Port `3000` or `8787` in use:** Set `PORT=8788` in `.env` (and `NEXT_PUBLIC_API_URL=http://localhost:8788`) or start Studio with `pnpm --filter @aakaar/studio exec next dev -p 3001`.
- **`.env` variables not picked up:** Ensure `.env` is in the repository root (`Aakaar/.env`) and restart `pnpm dev:api`.
- **OpenRouter 401 / auth error:** Verify `OPENROUTER_API_KEY` in `.env` is valid and has credits, or switch to `simulation` mode.
- **Docker not running:** Start Docker Desktop and confirm `docker info` succeeds before triggering a new generation.
- **Playwright Chromium errors:** Install Playwright Chromium (`pnpm --filter @aakaar/tools exec playwright install chromium`) or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to a local Chrome binary.
- **Database connection failure:** Ensure `DATABASE_URL` includes `?sslmode=require` and run `pnpm db:migrate` before starting `pnpm dev:api`.

---

## 20. Future Roadmap

The following directions follow logically from the current architecture and are **not yet implemented**:

- Server-backed discovery draft persistence and authenticated user ownership (Better Auth + Neon `user_id` scoping).
- Remote object storage for customer uploads and generated artifacts.
- Remote sandbox orchestration (separating Cloudflare Worker API/Workflows from an isolated container runner).
- Server-side multilingual voice transcription via the existing `TranscriptionService` interface.
- Richer visual/aesthetic evaluation and multi-page interaction testing in QA.

---

## 21. Conclusion

Aakaar demonstrates how non-technical website creation can be engineered as a deterministic, observable software pipeline: structured business discovery feeds typed Zod contracts, specialized AI agents reason under strict request and dollar budgets, untrusted code builds inside isolated Docker containers, and automated Playwright + `axe-core` QA verifies the rendered result before delivery.
