import {
  dropMissingFiles,
  InMemoryQuestionnairePersistenceAdapter,
  type QuestionnairePersistenceAdapter,
  type QuestionnaireState,
  toStorableDraft,
} from './questionnaire-state';

const DB_NAME = 'aakaar-discovery';
const STORE = 'drafts';
/** Drafts older than this are discarded on load. */
const MAX_DRAFT_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open draft storage'));
  });
}

async function run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = op(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error ?? new Error('Draft storage failed'));
      tx.onabort = () => reject(tx.error ?? new Error('Draft storage was aborted (storage may be full)'));
    });
  } finally {
    db.close();
  }
}

/**
 * Keeps the discovery draft in this browser, including uploaded photos (IndexedDB stores File objects natively),
 * so a refresh or closed tab never loses the owner's answers.
 */
export class IndexedDbQuestionnairePersistenceAdapter implements QuestionnairePersistenceAdapter {
  public readonly isDurable = true;

  async saveDraft(state: QuestionnaireState): Promise<{ savedAt: string }> {
    const savedAt = new Date().toISOString();
    await run('readwrite', (store) => store.put(toStorableDraft(state, savedAt), state.sessionId));
    return { savedAt };
  }

  async loadDraft(sessionId: string): Promise<QuestionnaireState | null> {
    const stored = await run<QuestionnaireState | undefined>('readonly', (store) => store.get(sessionId));
    if (!stored) return null;
    const age = stored.lastSavedAt ? Date.now() - Date.parse(stored.lastSavedAt) : Infinity;
    if (!(age < MAX_DRAFT_AGE_MS)) {
      await this.clearDraft(sessionId);
      return null;
    }
    return dropMissingFiles(stored);
  }

  async clearDraft(sessionId: string): Promise<void> {
    await run('readwrite', (store) => store.delete(sessionId));
  }
}

/** Browser storage when available (not in private modes that block IndexedDB), otherwise this tab only. */
export function createBrowserPersistenceAdapter(): QuestionnairePersistenceAdapter {
  if (typeof indexedDB === 'undefined') return new InMemoryQuestionnairePersistenceAdapter();
  return new IndexedDbQuestionnairePersistenceAdapter();
}
