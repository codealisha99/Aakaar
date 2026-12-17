import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  AgentRole,
  BuilderOutput,
  BuildValidationReport,
  DesignComplianceReport,
  DesignSpecification,
  FileArtifact,
  Generation,
  ObjectStorageAdapter,
  QAReport,
  sanitizeValue,
} from '@aakaar/shared';
import { computeSha256, type AakaarRepository } from '@aakaar/database';
import { resolveSandboxPath } from '@aakaar/sandbox';

const EXCLUDED_DIRS = new Set(['node_modules', '.git', '.next', '.turbo', '.cache']);
const EXCLUDED_FILE_PATTERNS = [/^\.env(?:\..+)?$/i, /\.pem$/i, /\.key$/i, /secret/i, /credential/i];

function isExcludedFile(name: string): boolean {
  return EXCLUDED_FILE_PATTERNS.some((pattern) => pattern.test(name));
}

function guessContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.html':
      return 'text/html; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    case '.js':
    case '.mjs':
    case '.cjs':
      return 'application/javascript; charset=utf-8';
    case '.ts':
    case '.tsx':
      return 'text/typescript; charset=utf-8';
    case '.json':
      return 'application/json; charset=utf-8';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.svg':
      return 'image/svg+xml';
    case '.log':
    case '.txt':
    case '.md':
      return 'text/plain; charset=utf-8';
    default:
      return 'application/octet-stream';
  }
}

function classifyWorkspaceFile(relPath: string): FileArtifact['category'] {
  const base = path.basename(relPath);
  if (
    base === 'package.json' ||
    base === 'package-lock.json' ||
    base === 'pnpm-lock.yaml' ||
    base === 'yarn.lock' ||
    base === 'tsconfig.json'
  ) {
    return 'manifest';
  }
  return 'source';
}

export class ArtifactPersistenceService {
  constructor(
    private readonly storage: ObjectStorageAdapter,
    private readonly repository: AakaarRepository
  ) {}

  async persistArtifact(params: {
    generationId: string;
    artifactPath: string;
    content: string | Uint8Array;
    category: FileArtifact['category'];
    createdByAgent: AgentRole;
    contentType?: string;
  }): Promise<FileArtifact> {
    const cleanRel = params.artifactPath.replace(/^\/+/, '');
    const storageKey = `generations/${params.generationId}/${cleanRel}`;
    const bytes =
      typeof params.content === 'string' ? Buffer.from(params.content, 'utf8') : params.content;
    const checksum = computeSha256(bytes);

    await this.storage.putObject(storageKey, bytes, params.contentType);

    return this.repository.saveFileArtifact({
      generationId: params.generationId,
      path: cleanRel,
      storageKey,
      checksum,
      category: params.category,
      sizeBytes: bytes.byteLength,
      contentType: params.contentType ?? guessContentType(cleanRel),
      createdByAgent: params.createdByAgent,
    });
  }

  async persistWorkspaceFiles(
    generationId: string,
    workspaceRoot: string
  ): Promise<FileArtifact[]> {
    const persisted: FileArtifact[] = [];
    const resolvedRoot = path.resolve(workspaceRoot);

    const walk = async (relDir: string) => {
      const absDir = relDir === '.' ? resolvedRoot : resolveSandboxPath(resolvedRoot, relDir);
      let entries;
      try {
        entries = await fs.readdir(absDir, { withFileTypes: true });
      } catch (error) {
        const err = error as { code?: string };
        if (err.code === 'ENOENT') return;
        throw error;
      }

      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (EXCLUDED_DIRS.has(entry.name)) continue;
          const nextRel = relDir === '.' ? entry.name : path.posix.join(relDir, entry.name);
          await walk(nextRel);
        } else if (entry.isFile()) {
          if (isExcludedFile(entry.name)) continue;
          const fileRel = relDir === '.' ? entry.name : path.posix.join(relDir, entry.name);
          const safeAbs = resolveSandboxPath(resolvedRoot, fileRel);
          const data = await fs.readFile(safeAbs);
          const artifact = await this.persistArtifact({
            generationId,
            artifactPath: path.posix.join('workspace', fileRel),
            content: new Uint8Array(data),
            category: classifyWorkspaceFile(fileRel),
            createdByAgent: 'builder',
          });
          persisted.push(artifact);
        }
      }
    };

    await walk('.');
    return persisted;
  }

  async persistGenerationArtifacts(params: {
    generation: Generation;
    workspaceRoot?: string;
    designSpec?: DesignSpecification | null;
    builderOutput?: BuilderOutput | null;
    designComplianceReport?: DesignComplianceReport | null;
    buildValidationReport?: BuildValidationReport | null;
    buildLogs?: string;
    browserEvidence?: QAReport | null;
    qaReport?: QAReport | null;
    screenshotPaths?: string[];
  }): Promise<FileArtifact[]> {
    const results: FileArtifact[] = [];
    const { generation } = params;

    if (params.workspaceRoot) {
      const wsArtifacts = await this.persistWorkspaceFiles(generation.id, params.workspaceRoot);
      results.push(...wsArtifacts);
    }

    if (params.designSpec) {
      results.push(
        await this.persistArtifact({
          generationId: generation.id,
          artifactPath: 'metadata/design-specification.json',
          content: JSON.stringify(params.designSpec, null, 2),
          category: 'spec',
          createdByAgent: 'designer',
          contentType: 'application/json; charset=utf-8',
        })
      );
    }

    if (params.builderOutput) {
      results.push(
        await this.persistArtifact({
          generationId: generation.id,
          artifactPath: 'metadata/builder-output.json',
          content: JSON.stringify(params.builderOutput, null, 2),
          category: 'report',
          createdByAgent: 'builder',
          contentType: 'application/json; charset=utf-8',
        })
      );
      if (params.builderOutput.implementationManifest) {
        results.push(
          await this.persistArtifact({
            generationId: generation.id,
            artifactPath: 'metadata/implementation-manifest.json',
            content: JSON.stringify(params.builderOutput.implementationManifest, null, 2),
            category: 'report',
            createdByAgent: 'builder',
            contentType: 'application/json; charset=utf-8',
          })
        );
      }
    }

    if (params.designComplianceReport) {
      results.push(
        await this.persistArtifact({
          generationId: generation.id,
          artifactPath: 'metadata/design-compliance-report.json',
          content: JSON.stringify(params.designComplianceReport, null, 2),
          category: 'report',
          createdByAgent: 'orchestrator',
          contentType: 'application/json; charset=utf-8',
        })
      );
    }

    if (params.buildValidationReport) {
      results.push(
        await this.persistArtifact({
          generationId: generation.id,
          artifactPath: 'metadata/build-validation-report.json',
          content: JSON.stringify(params.buildValidationReport, null, 2),
          category: 'report',
          createdByAgent: 'builder',
          contentType: 'application/json; charset=utf-8',
        })
      );
    }

    if (params.buildLogs) {
      results.push(
        await this.persistArtifact({
          generationId: generation.id,
          artifactPath: 'logs/build.log',
          content: params.buildLogs,
          category: 'log',
          createdByAgent: 'builder',
          contentType: 'text/plain; charset=utf-8',
        })
      );
    }

    if (params.browserEvidence) {
      results.push(
        await this.persistArtifact({
          generationId: generation.id,
          artifactPath: 'metadata/browser-qa-evidence.json',
          content: JSON.stringify(params.browserEvidence, null, 2),
          category: 'report',
          createdByAgent: 'qa',
          contentType: 'application/json; charset=utf-8',
        })
      );
    }

    if (params.qaReport) {
      results.push(
        await this.persistArtifact({
          generationId: generation.id,
          artifactPath: 'metadata/qa-report.json',
          content: JSON.stringify(params.qaReport, null, 2),
          category: 'report',
          createdByAgent: 'qa',
          contentType: 'application/json; charset=utf-8',
        })
      );
    }

    if (params.screenshotPaths && params.screenshotPaths.length > 0) {
      for (const shotPath of params.screenshotPaths) {
        try {
          const buf = await fs.readFile(shotPath);
          results.push(
            await this.persistArtifact({
              generationId: generation.id,
              artifactPath: path.posix.join('screenshots', path.basename(shotPath)),
              content: new Uint8Array(buf),
              category: 'screenshot',
              createdByAgent: 'qa',
            })
          );
        } catch {
          // Ignore missing screenshot file
        }
      }
    }

    const agentRuns = await this.repository.listAgentRuns(generation.id);
    const toolInvocations = await this.repository.listToolInvocations(generation.id);
    const normalModelCalls = agentRuns
      .filter((r) => !r.isRepair)
      .reduce((sum, r) => sum + (r.modelCalls ?? 1), 0);
    const repairModelCalls = agentRuns
      .filter((r) => Boolean(r.isRepair))
      .reduce((sum, r) => sum + (r.modelCalls ?? 1), 0);
    const summary = sanitizeValue({
      generation,
      agentRunCount: agentRuns.length,
      normalModelCalls,
      repairModelCalls,
      totalModelCalls: normalModelCalls + repairModelCalls,
      toolInvocationCount: toolInvocations.length,
      artifactCount: results.length + 1,
      persistedAt: new Date().toISOString(),
    });

    results.push(
      await this.persistArtifact({
        generationId: generation.id,
        artifactPath: 'metadata/generation-summary.json',
        content: JSON.stringify(summary, null, 2),
        category: 'summary',
        createdByAgent: 'orchestrator',
        contentType: 'application/json; charset=utf-8',
      })
    );

    return results;
  }
}
