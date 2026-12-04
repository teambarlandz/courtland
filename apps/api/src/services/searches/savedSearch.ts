// services/searches/savedSearch.ts — per-user saved property searches
// (docs/08 § listing, GET/POST/DELETE /v1/saved-searches, permission
// saved_search_manage). Store injected; Drizzle for production, memory for tests.
import { randomUUID } from "node:crypto";
import { savedSearches } from "@courtland/db";
import { and, eq, inArray } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

export interface SavedSearchRecord {
  id: string;
  userId: string;
  name: string;
  filters: Record<string, unknown>;
  alertsOn: boolean;
}

export interface SavedSearchStore {
  list(userId: string): Promise<SavedSearchRecord[]>;
  create(
    userId: string,
    input: { name: string; filters: Record<string, unknown>; alertsOn: boolean },
  ): Promise<SavedSearchRecord>;
  remove(userId: string, ids: readonly string[]): Promise<number>;
}

export function postgresSavedSearchStore(db: PostgresJsDatabase): SavedSearchStore {
  return {
    async list(userId) {
      const rows = await db.select().from(savedSearches).where(eq(savedSearches.userId, userId));
      return rows.map((row) => ({
        id: row.id,
        userId: row.userId,
        name: row.name,
        filters: row.filters as Record<string, unknown>,
        alertsOn: row.alertsOn,
      }));
    },
    async create(userId, input) {
      const rows = await db
        .insert(savedSearches)
        .values({ userId, name: input.name, filters: input.filters, alertsOn: input.alertsOn })
        .returning();
      const row = rows[0];
      if (!row) throw new Error("saved search insert returned no row");
      return {
        id: row.id,
        userId: row.userId,
        name: row.name,
        filters: row.filters as Record<string, unknown>,
        alertsOn: row.alertsOn,
      };
    },
    async remove(userId, ids) {
      const deleted = await db
        .delete(savedSearches)
        .where(and(eq(savedSearches.userId, userId), inArray(savedSearches.id, [...ids])))
        .returning({ id: savedSearches.id });
      return deleted.length;
    },
  };
}

export function memorySavedSearchStore(seed: SavedSearchRecord[] = []): SavedSearchStore {
  const rows = [...seed];
  return {
    async list(userId) {
      return rows.filter((item) => item.userId === userId).map((item) => ({ ...item }));
    },
    async create(userId, input) {
      const record: SavedSearchRecord = { id: randomUUID(), userId, ...input };
      rows.push(record);
      return { ...record };
    },
    async remove(userId, ids) {
      const wanted = new Set(ids);
      let removed = 0;
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (rows[i]?.userId === userId && wanted.has(rows[i]?.id ?? "")) {
          rows.splice(i, 1);
          removed += 1;
        }
      }
      return removed;
    },
  };
}
