// services/properties/media.ts — property_media rules: one cover, sparse
// ordering, 30 assets per property (docs/14 §4, §6). The store owns the
// transaction; the service owns the authorisation and the public projection.

import { randomUUID } from "node:crypto";
import { propertyMedia } from "@courtland/db";
import { MAX_MEDIA_PER_PROPERTY } from "@courtland/media";
import type { MediaKind, PropertyMedia } from "@courtland/types";
import { and, asc, count, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { ConflictError, NotFoundError } from "../../lib/errors.ts";

export interface PropertyMediaRecord extends PropertyMedia {
  byteSize: number | null;
  format: string | null;
  blurhash: string | null;
}

export interface MediaCreateInput {
  publicId: string;
  kind: MediaKind;
  altText: string;
  isCover: boolean;
  width?: number;
  height?: number;
  byteSize?: number;
  format?: string;
  blurhash?: string;
}

export interface MediaUpdateInput {
  altText?: string;
  kind?: MediaKind;
  isCover?: boolean;
}

export interface PropertyMediaStore {
  list(propertyId: string): Promise<PropertyMediaRecord[]>;
  add(propertyId: string, input: MediaCreateInput): Promise<PropertyMediaRecord>;
  update(
    propertyId: string,
    mediaId: string,
    patch: MediaUpdateInput,
  ): Promise<PropertyMediaRecord>;
  remove(propertyId: string, mediaId: string): Promise<void>;
  reorder(propertyId: string, orderedPublicIds: string[]): Promise<PropertyMediaRecord[]>;
  count(propertyId: string): Promise<number>;
}

export function toPropertyMedia(record: PropertyMediaRecord): PropertyMedia {
  return {
    id: record.id,
    propertyId: record.propertyId,
    publicId: record.publicId,
    kind: record.kind,
    sortOrder: record.sortOrder,
    altText: record.altText,
    width: record.width,
    height: record.height,
    isCover: record.isCover,
  };
}

export function postgresMediaStore(db: PostgresJsDatabase): PropertyMediaStore {
  return {
    async list(propertyId) {
      return db
        .select()
        .from(propertyMedia)
        .where(eq(propertyMedia.propertyId, propertyId))
        .orderBy(asc(propertyMedia.sortOrder), asc(propertyMedia.id));
    },

    async add(propertyId, input) {
      return db.transaction(async (tx) => {
        if (input.isCover) {
          await tx
            .update(propertyMedia)
            .set({ isCover: false })
            .where(eq(propertyMedia.propertyId, propertyId));
        }
        const orderRows = await tx
          .select({ next: sql<number>`coalesce(max(${propertyMedia.sortOrder}), -1) + 1` })
          .from(propertyMedia)
          .where(eq(propertyMedia.propertyId, propertyId));
        const sortOrder = Number(orderRows[0]?.next ?? 0);
        const inserted = await tx
          .insert(propertyMedia)
          .values({
            propertyId,
            publicId: input.publicId,
            kind: input.kind,
            sortOrder,
            altText: input.altText,
            width: input.width ?? null,
            height: input.height ?? null,
            byteSize: input.byteSize ?? null,
            format: input.format ?? null,
            blurhash: input.blurhash ?? null,
            isCover: input.isCover,
          })
          .returning();
        const row = inserted[0];
        if (!row) throw new Error("media insert returned no row");
        return row as PropertyMediaRecord;
      });
    },

    async update(propertyId, mediaId, patch) {
      return db.transaction(async (tx) => {
        if (patch.isCover === true) {
          await tx
            .update(propertyMedia)
            .set({ isCover: false })
            .where(eq(propertyMedia.propertyId, propertyId));
        }
        const values: Partial<typeof propertyMedia.$inferInsert> = {};
        if (patch.altText !== undefined) values.altText = patch.altText;
        if (patch.kind !== undefined) values.kind = patch.kind;
        if (patch.isCover !== undefined) values.isCover = patch.isCover;
        const updated = await tx
          .update(propertyMedia)
          .set(values)
          .where(and(eq(propertyMedia.id, mediaId), eq(propertyMedia.propertyId, propertyId)))
          .returning();
        const row = updated[0];
        if (!row) throw new NotFoundError("Media not found");
        return row as PropertyMediaRecord;
      });
    },

    async remove(propertyId, mediaId) {
      const removed = await db
        .delete(propertyMedia)
        .where(and(eq(propertyMedia.id, mediaId), eq(propertyMedia.propertyId, propertyId)))
        .returning({ id: propertyMedia.id });
      if (removed.length === 0) throw new NotFoundError("Media not found");
    },

    async reorder(propertyId, orderedPublicIds) {
      return db.transaction(async (tx) => {
        for (const [index, publicId] of orderedPublicIds.entries()) {
          await tx
            .update(propertyMedia)
            .set({ sortOrder: index })
            .where(
              and(eq(propertyMedia.propertyId, propertyId), eq(propertyMedia.publicId, publicId)),
            );
        }
        return tx
          .select()
          .from(propertyMedia)
          .where(eq(propertyMedia.propertyId, propertyId))
          .orderBy(asc(propertyMedia.sortOrder), asc(propertyMedia.id));
      });
    },

    async count(propertyId) {
      const rows = await db
        .select({ n: count() })
        .from(propertyMedia)
        .where(eq(propertyMedia.propertyId, propertyId));
      return Number(rows[0]?.n ?? 0);
    },
  };
}

interface MemoryMediaStore extends PropertyMediaStore {
  rows: PropertyMediaRecord[];
}

export function memoryMediaStore(initial: Partial<PropertyMediaRecord>[] = []): MemoryMediaStore {
  const rows: PropertyMediaRecord[] = initial.map((partial, index) => ({
    id: partial.id ?? randomUUID(),
    propertyId: partial.propertyId ?? randomUUID(),
    publicId: partial.publicId ?? `courtland/properties/test/${index}`,
    kind: partial.kind ?? "image",
    sortOrder: partial.sortOrder ?? index,
    altText: partial.altText ?? "",
    width: partial.width ?? null,
    height: partial.height ?? null,
    isCover: partial.isCover ?? false,
    byteSize: partial.byteSize ?? null,
    format: partial.format ?? null,
    blurhash: partial.blurhash ?? null,
  }));

  const sorted = (propertyId: string) =>
    rows
      .filter((row) => row.propertyId === propertyId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));

  const store: MemoryMediaStore = {
    rows,
    async list(propertyId) {
      return sorted(propertyId);
    },
    async add(propertyId, input) {
      if (rows.filter((row) => row.propertyId === propertyId).length >= MAX_MEDIA_PER_PROPERTY) {
        throw new ConflictError(
          `A property may have at most ${MAX_MEDIA_PER_PROPERTY} media items`,
        );
      }
      if (input.isCover) {
        for (const row of rows) {
          if (row.propertyId === propertyId) row.isCover = false;
        }
      }
      const row: PropertyMediaRecord = {
        id: randomUUID(),
        propertyId,
        publicId: input.publicId,
        kind: input.kind,
        sortOrder: sorted(propertyId).length,
        altText: input.altText,
        width: input.width ?? null,
        height: input.height ?? null,
        isCover: input.isCover,
        byteSize: input.byteSize ?? null,
        format: input.format ?? null,
        blurhash: input.blurhash ?? null,
      };
      rows.push(row);
      return row;
    },
    async update(propertyId, mediaId, patch) {
      const row = rows.find((item) => item.id === mediaId && item.propertyId === propertyId);
      if (!row) throw new NotFoundError("Media not found");
      if (patch.isCover === true) {
        for (const item of rows) {
          if (item.propertyId === propertyId) item.isCover = false;
        }
      }
      if (patch.altText !== undefined) row.altText = patch.altText;
      if (patch.kind !== undefined) row.kind = patch.kind;
      if (patch.isCover !== undefined) row.isCover = patch.isCover;
      return row;
    },
    async remove(propertyId, mediaId) {
      const index = rows.findIndex((item) => item.id === mediaId && item.propertyId === propertyId);
      if (index < 0) throw new NotFoundError("Media not found");
      rows.splice(index, 1);
    },
    async reorder(propertyId, orderedPublicIds) {
      for (const [index, publicId] of orderedPublicIds.entries()) {
        const row = rows.find(
          (item) => item.propertyId === propertyId && item.publicId === publicId,
        );
        if (row) row.sortOrder = index;
      }
      return sorted(propertyId);
    },
    async count(propertyId) {
      return rows.filter((row) => row.propertyId === propertyId).length;
    },
  };
  return store;
}
