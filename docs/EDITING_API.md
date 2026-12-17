# Site editing: versions, prompt revisions, guided questions

A **version** is a generation. All versions of a site share one `projectId`.
A **revision** is a new generation whose `parentGenerationId` points at the version it edits:
the Builder changes the parent's existing files (no redesign) using the user's instructions,
then QA/compliance/repair run as usual.

The project's **current version** is `projects.current_generation_id`. It is set automatically when
a generation of that project completes, and explicitly by "restore".

## Data (migration `0006_versions_and_revisions.sql`)

- `generations.parent_generation_id TEXT NULL`
- `generations.revision_request TEXT NULL` (the instructions that produced this version)
- `projects.current_generation_id TEXT NULL`

`Generation` gains optional `parentGenerationId`, `revisionRequest`; `Project` gains optional `currentGenerationId`.

## Worker API (`apps/api`)

### `POST /generations/:id/revisions`
Body: `{ "instructions": string (1..4000), "source"?: "prompt" | "guided" }`
- Parent must exist (404) and be `completed` (409 `PARENT_NOT_READY` otherwise).
- Creates a generation in the parent's project with `parentGenerationId = :id`, `revisionRequest = instructions`,
  triggers the runner with `revision: { parentGenerationId, instructions }`.
- Shares the hourly generation cap (429 `RATE_LIMITED`) and 503 `WORKFLOW_UNAVAILABLE` behaviour of `POST /generations`.
- 202 → `{ "generationId", "projectId", "parentGenerationId", "status" }`

### `POST /generations/:id/edits` (direct visual edits, no LLM)
Body: `{ "files": Array<{ "path": string; "content": string }> (1..20), "summary"?: string (≤500) }`
- Parent must exist (404) and be `completed` (409 `PARENT_NOT_READY`).
- Each `path` must start with `workspace/`, contain no `..` or NUL, have a text extension
  (`.html .htm .css .js .mjs .json .svg .txt .md`), be ≤ 512 KB as UTF-8, appear once, and already exist among the
  parent's `workspace/*` artifacts. Otherwise 400 `VALIDATION_ERROR`.
- Creates a version in the parent's project: `parentGenerationId = parent`, `revisionRequest = summary` (or `"Manual edits"`),
  `status = completed`, `executionStatus = completed`, `validationStatus` copied from the parent (not re-validated),
  `completedAt` set. The parent's `workspace/*` bytes are copied server-side, the edited files replace their copies,
  the parent's design spec is copied (so later AI revisions of this version still work), and the project's current
  version moves to the new one. No workflow run, no hourly cap.
- Repository method: `createManualVersion` (InMemory, Postgres, and FileAakaarRepository via InMemory). It bypasses the
  generation transition guard on purpose.
- Storage: `ObjectStorageAdapter.copyPrefix(from, to, overrides)`. Postgres runs the copy and overrides in one Neon transaction.
- Worker subrequests (Postgres): parent lookup, parent artifacts, parent design spec, one storage transaction, one
  repository batch = 5, independent of file count.
- 201 → `{ "generationId", "projectId", "parentGenerationId", "status": "completed" }`

### `GET /projects/:projectId/versions`
200 →
```json
{
  "projectId": "proj_x",
  "projectName": "Mangalorian Bakery",
  "currentGenerationId": "gen_b",
  "versions": [
    {
      "generationId": "gen_a",
      "version": 1,
      "status": "completed",
      "createdAt": "...",
      "completedAt": "...",
      "parentGenerationId": null,
      "revisionRequest": null,
      "isCurrent": false,
      "previewUrl": "https://<worker>/generations/gen_a/preview/"
    }
  ]
}
```
Ordered by `createdAt` ascending; `version` is the 1-based position. `previewUrl` is null unless the
version has a stored `workspace/index.html`. When `currentGenerationId` is null, the latest completed version is current.

### `POST /projects/:projectId/current`
Body: `{ "generationId": string }` — must belong to the project (404) and be `completed` (409).
200 → `{ "projectId", "currentGenerationId" }`

### `GET /generations/:id/suggestions`
Proxied to the runner (`POST {EXECUTION_RUNNER_URL}/api/suggest`, Bearer token). Synchronous (~10–30s).
200 →
```json
{
  "generationId": "gen_a",
  "questions": [
    {
      "id": "q1",
      "question": "Should visitors be able to see your opening hours on the home page?",
      "why": "Hours were not provided, so the site has no visit-planning info.",
      "options": ["Yes, add an hours section", "No, keep it as is"],
      "allowFreeText": true
    }
  ]
}
```
3–5 questions, each with 2–4 short options. Answers are turned into revision instructions by the client
(`Q: … A: …` lines) and sent to `POST /generations/:id/revisions` with `source: "guided"`.

## Runner (`apps/runner`)

- `POST /api/run` accepts optional `revision: { parentGenerationId: string, instructions: string }`.
- `POST /api/suggest` `{ generationId }` → `{ generationId, questions }` (same shape as above), single LLM call,
  grounded in the business spec, design spec and latest QA report.
