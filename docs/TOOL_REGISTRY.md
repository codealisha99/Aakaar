# Aakaar Tool Registry

All agent tools are registered in `ToolRegistry` (`packages/tools/src/registry/index.ts`).

Every tool defines:
- `name`: unique identifier
- `description`: LLM-facing description
- `inputSchema`: Zod schema validated before execution
- `allowedAgents`: explicit `AgentRole[]` allowlist enforced at runtime (`PermissionDeniedError` if violated)
- `execute(input, ctx)`: handler receiving `ToolExecutionContext`

Every call (success, error, or denied) is recorded in `ToolRegistry.getAuditLog()` with `agentRole`, `generationId`, `toolName`, `inputMetadata` (with secrets redacted and large file contents summarized), `status`, `durationMs`, and `error`.

## Registered Tools by Agent

### Orchestrator (`orchestrator`)
- `get_project_state` — Inspect project details and design/QA status
- `get_generation_status` — Get generation status, iteration, and repair counts
- `create_task` — Create a tracked task with optional dependencies
- `get_task_status` — Get task status by ID
- `list_tasks` — List all tasks for the generation
- `delegate_to_designer` — Record delegation to Designer
- `delegate_to_builder` — Record delegation to Builder
- `delegate_to_qa` — Record delegation to QA
- `get_agent_result` — Retrieve recorded task result
- `request_repair` — Record a repair delegation to Builder
- `mark_generation_complete` — Transition generation to `completed`
- `mark_generation_failed` — Transition generation to `failed`

### Designer (`designer`)
- `get_business_specification` — Read `BusinessSpecification`
- `get_project_assets` — List project assets in object storage
- `list_available_assets` — List available asset keys
- `read_asset_metadata` — Read asset existence and size
- `inspect_reference_metadata` — Read brand colors, constraints, and contact info
- `save_design_specification` — Validate and persist `DesignSpecification`

### Builder (`builder`)
- `list_files` — List files in sandbox workspace
- `read_file` — Read file in sandbox workspace
- `create_directory` — Create directory in sandbox workspace
- `write_file` — Write file in sandbox workspace
- `edit_file` — Replace text in sandbox file
- `delete_file` — Delete file in sandbox workspace
- `inspect_project_structure` — Inspect directory tree
- `run_approved_command` — Execute allowlisted command in Docker container
- `install_approved_dependencies` — Install allowlisted npm packages
- `run_build` — Run `npm run build` in container
- `get_build_result` — Get last build result
- `get_sandbox_status` — Get container & preview status
- `publish_preview` — Start preview server and return `127.0.0.1:<port>` URL

### QA (`qa`)
- `inspect_preview` — Inspect running preview URL and status
- `open_browser` — Open headless Playwright Chromium session
- `navigate_browser` — Navigate to URL and return status/title
- `take_screenshot` — Capture full-page screenshot
- `inspect_console` — Retrieve browser console logs & page errors
- `inspect_page` — Inspect DOM headings, links, forms, images, text length
- `run_playwright_test` — Run deterministic Playwright smoke test suite
- `check_responsive_viewport` — Check viewport for horizontal overflow
- `read_project_file` — Read-only access to sandbox files
- `create_qa_report` — Validate and persist `QAReport`
