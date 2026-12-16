import { serve } from '@hono/node-server';
import {
  createNeonDb,
  FileAakaarRepository,
  FilesystemObjectStorageAdapter,
  PostgresAakaarRepository,
} from '@aakaar/database';
import { createApiApp } from './app.js';

const port = Number.parseInt(process.env.PORT ?? '8787', 10);
const repository = process.env.DATABASE_URL
  ? new PostgresAakaarRepository(createNeonDb(process.env.DATABASE_URL))
  : new FileAakaarRepository();
const storage = new FilesystemObjectStorageAdapter();

const app = createApiApp({
  repository,
  storage,
  triggerWorkflow: async ({ generationId }) => {
    console.log(`[dev-server] Generation ${generationId} queued.`);
  },
});

console.log(`Aakaar API listening on http://localhost:${port}`);
if (repository instanceof FileAakaarRepository) {
  console.log(`Using FileAakaarRepository: ${repository.filePath}`);
}
console.log(`Using FilesystemObjectStorageAdapter: ${storage.rootDir}`);
serve({ fetch: app.fetch, port });
