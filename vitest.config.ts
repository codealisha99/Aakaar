import path from 'node:path';
import { defineConfig } from 'vitest/config';

const r = (p: string) => path.resolve(__dirname, p);

export default defineConfig({
  resolve: {
    alias: {
      '@aakaar/shared': r('packages/shared/src/index.ts'),
      '@aakaar/ai': r('packages/ai/src/index.ts'),
      '@aakaar/sandbox': r('packages/sandbox/src/index.ts'),
      '@aakaar/tools': r('packages/tools/src/index.ts'),
      '@aakaar/agents': r('packages/agents/src/index.ts'),
      '@aakaar/database/worker': r('packages/database/src/worker.ts'),
      '@aakaar/database': r('packages/database/src/index.ts'),
      '@aakaar/workflow': r('packages/workflow/src/index.ts'),
      '@aakaar/design-kit': r('packages/design-kit/src/index.ts'),
      'ai/test': r('packages/agents/node_modules/ai/test/dist/index.mjs'),
      'ai': r('packages/agents/node_modules/ai/dist/index.mjs'),
    },
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
