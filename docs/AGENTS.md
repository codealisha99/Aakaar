# Aakaar Agents

All four agents inherit from `BaseAgent` (`packages/agents/src/core/base-agent.ts`) and execute via the Vercel AI SDK (`generateText` + `Output.object`) against OpenRouter.

## 1. Orchestrator Agent (`@aakaar/agents/orchestrator`)
- **Role:** Central planner and evaluator.
- **Input:** `OrchestratorInputSchema` (generationId, iteration, repairAttempts, maxRepairAttempts, hasDesignSpec, hasBuild, lastQAReport, goal).
- **Output:** `OrchestratorDecisionSchema` (`decision`: `delegate | request_repair | complete | fail`).
- **Permitted Tools:** `get_project_state`, `get_generation_status`, `create_task`, `get_task_status`, `list_tasks`, `delegate_to_designer`, `delegate_to_builder`, `delegate_to_qa`, `get_agent_result`, `request_repair`, `mark_generation_complete`, `mark_generation_failed`.

## 2. Designer Agent (`@aakaar/agents/designer`)
- **Role:** Translates `BusinessSpecification` into a `DesignSpecification`.
- **Input:** `DesignerInputSchema` (generationId, projectId, taskDescription).
- **Output:** `DesignSpecificationSchema` (designDirection, brandInterpretation, colorTokens, typography, spacingSystem, pageStructure, componentSpecifications, responsiveRules, interactionRequirements, accessibilityRequirements).
- **Permitted Tools:** `get_business_specification`, `get_project_assets`, `list_available_assets`, `read_asset_metadata`, `inspect_reference_metadata`, `save_design_specification`.
- **Restrictions:** Cannot read/write source files or execute terminal commands.

## 3. Builder Agent (`@aakaar/agents/builder`)
- **Role:** Implements the website inside the isolated sandbox, runs builds, and starts the preview server.
- **Input:** `BuilderInputSchema` (generationId, projectId, taskDescription, businessSpec, designSpec, repairInstructions).
- **Output:** `BuilderOutputSchema` (filesCreated, filesModified, dependenciesAdded, buildResult, errorsEncountered, remainingWork, previewInfo).
- **Permitted Tools:** `list_files`, `read_file`, `create_directory`, `write_file`, `edit_file`, `delete_file`, `inspect_project_structure`, `run_approved_command`, `install_approved_dependencies`, `run_build`, `get_build_result`, `get_sandbox_status`, `publish_preview`.

## 4. QA Agent (`@aakaar/agents/qa`)
- **Role:** Independently verifies the running preview using Playwright and produces a `QAReport`.
- **Input:** `QAInputSchema` (generationId, projectId, taskDescription, previewUrl, requirementsSummary).
- **Output:** `QAReportSchema` (`status`: `passed | failed | needs_review`, `summary`, `issues[]`).
- **Permitted Tools:** `inspect_preview`, `open_browser`, `navigate_browser`, `take_screenshot`, `inspect_console`, `inspect_page`, `run_playwright_test`, `check_responsive_viewport`, `read_project_file`, `create_qa_report`.
- **Restrictions:** Strictly read-only on project files; cannot modify code or run terminal commands.
