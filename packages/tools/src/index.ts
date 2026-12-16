import { Logger } from '@aakaar/shared';
import { registerBrowserAndQATools } from './browser/index.js';
import { registerFilesystemTools } from './filesystem/index.js';
import { registerProjectTools } from './project/index.js';
import { ToolRegistry } from './registry/index.js';
import { registerSandboxTools } from './sandbox/index.js';

export * from './registry/index.js';
export * from './project/index.js';
export * from './filesystem/index.js';
export * from './sandbox/index.js';
export * from './browser/index.js';

export function createDefaultToolRegistry(logger?: Logger): ToolRegistry {
  const registry = new ToolRegistry(logger);
  registerProjectTools(registry);
  registerFilesystemTools(registry);
  registerSandboxTools(registry);
  registerBrowserAndQATools(registry);
  return registry;
}
