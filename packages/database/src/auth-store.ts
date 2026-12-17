import { and, eq, gt } from 'drizzle-orm';
import type { NeonDb } from './worker-client.js';
import * as schema from './schema/index.js';

export interface UserAccount {
  id: string;
  email: string;
  name: string | null;
  passwordHash: string;
  createdAt: string;
}

export interface NewUserAccount {
  email: string;
  name: string | null;
  passwordHash: string;
}

/** Accounts and sessions. Emails arrive already normalised; tokens arrive already hashed. */
export interface AuthStore {
  /** Null when the email is already registered. */
  createUser(input: NewUserAccount): Promise<UserAccount | null>;
  findUserByEmail(email: string): Promise<UserAccount | null>;
  createSession(tokenHash: string, userId: string, expiresAt: Date): Promise<void>;
  /** The session's user, or null when the session is unknown or expired. */
  findSessionUser(tokenHash: string): Promise<UserAccount | null>;
  deleteSession(tokenHash: string): Promise<void>;
}

const newUserId = () => `usr_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

// ponytail: process memory only, so accounts vanish when the dev server restarts; set DATABASE_URL to keep them.
export class InMemoryAuthStore implements AuthStore {
  private readonly users = new Map<string, UserAccount>();
  private readonly sessions = new Map<string, { userId: string; expiresAt: Date }>();

  async createUser(input: NewUserAccount): Promise<UserAccount | null> {
    if (await this.findUserByEmail(input.email)) return null;
    const user: UserAccount = { id: newUserId(), ...input, createdAt: new Date().toISOString() };
    this.users.set(user.id, user);
    return user;
  }

  async findUserByEmail(email: string): Promise<UserAccount | null> {
    return Array.from(this.users.values()).find((u) => u.email === email) ?? null;
  }

  async createSession(tokenHash: string, userId: string, expiresAt: Date): Promise<void> {
    this.sessions.set(tokenHash, { userId, expiresAt });
  }

  async findSessionUser(tokenHash: string): Promise<UserAccount | null> {
    const session = this.sessions.get(tokenHash);
    if (!session || session.expiresAt.getTime() <= Date.now()) return null;
    return this.users.get(session.userId) ?? null;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    this.sessions.delete(tokenHash);
  }
}

const toAccount = (row: typeof schema.users.$inferSelect): UserAccount => ({
  id: row.id,
  email: row.email,
  name: row.name,
  passwordHash: row.passwordHash,
  createdAt: row.createdAt.toISOString(),
});

export class PostgresAuthStore implements AuthStore {
  constructor(private readonly db: NeonDb) {}

  async createUser(input: NewUserAccount): Promise<UserAccount | null> {
    const rows = await this.db
      .insert(schema.users)
      .values({ id: newUserId(), ...input })
      .onConflictDoNothing({ target: schema.users.email })
      .returning();
    return rows[0] ? toAccount(rows[0]) : null;
  }

  async findUserByEmail(email: string): Promise<UserAccount | null> {
    const rows = await this.db.select().from(schema.users).where(eq(schema.users.email, email));
    return rows[0] ? toAccount(rows[0]) : null;
  }

  async createSession(tokenHash: string, userId: string, expiresAt: Date): Promise<void> {
    await this.db.insert(schema.sessions).values({ tokenHash, userId, expiresAt });
  }

  async findSessionUser(tokenHash: string): Promise<UserAccount | null> {
    const rows = await this.db
      .select({ user: schema.users })
      .from(schema.sessions)
      .innerJoin(schema.users, eq(schema.sessions.userId, schema.users.id))
      .where(and(eq(schema.sessions.tokenHash, tokenHash), gt(schema.sessions.expiresAt, new Date())));
    return rows[0] ? toAccount(rows[0].user) : null;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, tokenHash));
  }
}
