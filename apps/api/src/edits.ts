import { z } from 'zod';
import {
  type DesignSpecification,
  type Generation,
  type ObjectStorageAdapter,
  ValidationError,
} from '@aakaar/shared';
import type { AakaarRepository, ManualVersionArtifact } from '@aakaar/database';

export const MAX_EDIT_FILES = 20;
export const MAX_EDIT_FILE_BYTES = 512 * 1024;
const WORKSPACE_PREFIX = 'workspace/';
const EDITABLE_EXTENSIONS = new Set(['.html', '.htm', '.css', '.js', '.mjs', '.json', '.svg', '.txt', '.md']);

export const CreateEditRequestSchema = z.object({
  files: z
    .array(z.object({ path: z.string(), content: z.string() }))
    .min(1)
    .max(MAX_EDIT_FILES),
  summary: z.string().max(500).optional(),
});
export type CreateEditRequest = z.infer<typeof CreateEditRequestSchema>;

/** Why `path` can't be edited, or null when it is a well-formed editable workspace path. */
export function editPathProblem(path: string): string | null {
  if (!path.startsWith(WORKSPACE_PREFIX)) return 'must start with workspace/';
  if (path.includes('..') || path.includes('\0')) return 'must not contain ".." or NUL';
  const dot = path.lastIndexOf('.');
  const ext = dot >= 0 ? path.slice(dot).toLowerCase() : '';
  if (!EDITABLE_EXTENSIONS.has(ext)) return 'is not an editable text file';
  return null;
}

/** Throws ValidationError (400) for any file that is malformed, duplicated, oversized, or not in the parent. */
export function validateEditFiles(files: CreateEditRequest['files'], parentPaths: ReadonlySet<string>): void {
  const seen = new Set<string>();
  for (const file of files) {
    const problem = editPathProblem(file.path);
    if (problem) throw new ValidationError(`Edit path ${file.path} ${problem}.`, { path: file.path });
    if (!parentPaths.has(file.path)) {
      throw new ValidationError(`${file.path} is not a file of the version being edited.`, { path: file.path });
    }
    if (seen.has(file.path)) throw new ValidationError(`${file.path} is listed more than once.`, { path: file.path });
    seen.add(file.path);
    if (new TextEncoder().encode(file.content).byteLength > MAX_EDIT_FILE_BYTES) {
      throw new ValidationError(`${file.path} is larger than 512 KB.`, { path: file.path });
    }
  }
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface ManualEditDeps {
  repository: AakaarRepository;
  storage: ObjectStorageAdapter;
}

/**
 * Creates a completed version from `parent` with the requested files replaced. No LLM, no workflow.
 *
 * Worker subrequest budget (Postgres, Neon HTTP): parent artifacts read (1) + parent design spec read (1)
 * + one storage transaction for the prefix copy and overrides (1) + one repository batch for the
 * generation, design spec, artifact rows and project pointer (1) = 4, plus the parent lookup in the route = 5.
 * Bytes never pass through the Worker for unchanged files: the copy is server-side SQL.
 */
export async function createManualVersion(
  deps: ManualEditDeps,
  parent: Generation,
  request: CreateEditRequest
): Promise<Generation> {
  const parentArtifacts = (await deps.repository.listFileArtifacts(parent.id)).filter(
    (a) => a.path.startsWith(WORKSPACE_PREFIX) && Boolean(a.storageKey)
  );
  validateEditFiles(request.files, new Set(parentArtifacts.map((a) => a.path)));

  const id = `gen_${globalThis.crypto.randomUUID()}`;
  const edited = new Map(request.files.map((f) => [f.path, f.content]));
  const encoder = new TextEncoder();
  const overrides: Array<{ key: string; body: string; contentType?: string }> = [];
  const artifacts: ManualVersionArtifact[] = [];

  for (const a of parentArtifacts) {
    const storageKey = `generations/${id}/${a.path}`;
    const content = edited.get(a.path);
    if (content === undefined) {
      // Unchanged: copied by copyPrefix; the stored checksum and size still hold.
      artifacts.push({
        path: a.path,
        storageKey,
        checksum: a.checksum,
        category: a.category,
        sizeBytes: a.sizeBytes,
        contentType: a.contentType,
        createdByAgent: a.createdByAgent,
      });
    } else {
      const bytes = encoder.encode(content);
      overrides.push({ key: storageKey, body: content, contentType: a.contentType });
      artifacts.push({
        path: a.path,
        storageKey,
        checksum: await sha256Hex(bytes),
        category: a.category,
        sizeBytes: bytes.byteLength,
        contentType: a.contentType,
        createdByAgent: a.createdByAgent,
      });
    }
  }

  await deps.storage.copyPrefix(`generations/${parent.id}/${WORKSPACE_PREFIX}`, `generations/${id}/${WORKSPACE_PREFIX}`, overrides);

  // Strip ids so the repository mints a fresh design spec id for the new version.
  const parentDesign = await deps.repository.getDesignSpecification(parent.id);
  const designSpec: DesignSpecification | null = parentDesign
    ? (({ id: _id, generationId: _gen, ...spec }) => spec)(parentDesign)
    : null;

  return deps.repository.createManualVersion({
    id,
    parent,
    revisionRequest: request.summary?.trim() || 'Manual edits',
    designSpec,
    artifacts,
  });
}
