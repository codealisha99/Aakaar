# Aakaar Sandbox Architecture

## Overview

`packages/sandbox` provides an isolated execution environment behind a provider-independent `SandboxProvider` interface (`packages/sandbox/src/core/provider.ts`).

For local development, `DockerSandboxProvider` runs one isolated Docker container per generation. In production, Cloudflare Workers must never run generated code directly; instead, implement `SandboxProvider` against a remote/hosted sandbox service.

## Lifecycle

1. `checkAvailability()` verifies the Docker daemon via `docker info`. If unavailable, it throws `SandboxError` and **never** falls back to host execution.
2. `createSandbox()` creates `.aakaar-sandboxes/<generationId>` and starts a container (`node:20-alpine` or `infrastructure/docker/Dockerfile.sandbox`).
3. `SandboxFilesystem` reads, writes, edits, lists, and deletes files strictly within the generation's workspace root.
4. `SandboxTerminal` runs allowlisted commands via `execFile` (no shell interpolation).
5. `BuildManager` installs allowlisted npm packages and runs `npm run build`.
6. `PreviewManager` starts the preview server in the container and resolves its `127.0.0.1:<ephemeralPort>` URL.
7. `destroySandbox()` removes the container (`docker rm -f`) and deletes the workspace directory.

## Security Controls

- **Non-root container:** `--user 1000:1000`
- **Capability & privilege restrictions:** `--cap-drop=ALL`, `--security-opt=no-new-privileges:true`
- **Resource limits:** `--memory`, `--cpus`, `--pids-limit 128`, command timeouts
- **Path traversal guard:** `resolveSandboxPath()` rejects `..`, absolute paths, and null bytes
- **Command & package allowlists:** Only `APPROVED_SANDBOX_COMMANDS` and `APPROVED_PACKAGES` are permitted; shell metacharacters (`;`, `&`, `|`, `` ` ``, `$`, `<`, `>`, etc.) are rejected.
- **No Docker socket or host secrets:** Never mounted or passed into containers.

## Honest Security Limitations (MVP)

- **Preview networking:** When `networkMode: 'bridge'` is used to allow `npm install` or host Playwright access to the preview port (`-p 127.0.0.1:0:3000`), the container has outbound bridge network access. Future hosted sandboxes should use a dedicated egress proxy or separate build/preview network policies.
- **Host bind mount:** Local Docker bind-mounts a per-generation directory on the host; symlink attacks inside the container should be mitigated in hosted sandboxes using ephemeral container-local volumes (no host bind mount).
