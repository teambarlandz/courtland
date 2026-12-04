// services/properties/queries.ts — the property read/write store. One
// interface, two implementations: Drizzle for production and an in-memory
// store for route tests. Visibility is enforced here as well as in RLS:
// anonymous callers only see published rows, owners also see their own drafts.

import { randomUUID } from "node:crypto";
import { contracts, owners, properties } from "@courtland/db";
import type { ListingType, PropertyFilters, PropertyStatus, PropertyType } from "@courtland/types";
import { formatReference } from "@courtland/utils";
import type { SQL } from "drizzle-orm";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { ValidationFailedError } from "../../lib/errors.ts";
import type { CursorSpec, PropertySortField, SortSpec } from "../search/queryParser.ts";

const PUBLIC_PROPERTY_STATUSES = ["published", "let_agreed", "under_offer"] as const;

export interface PropertyViewer {
  userId: string | null;
  permissions: readonly string[];
  ownerId?: string | null;
}

export interface PropertyRecord {
  id: string;
  reference: string;
  slug: string;
  title: string;
  description: string;
  listingType: ListingType;
  propertyType: PropertyType;
  status: PropertyStatus;
  ownerId: string;
  ownerDisplayName: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  lga: string;
  state: string;
  latitude: number | null;
  longitude: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  toilets: number | null;
  sizeSqm: number | null;
  amenities: string[];
  priceKobo: number;
  priceCadence: string;
  negotiable: boolean;
  coverPhotoPublicId: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  createdBy: string | null;
  unitCount: number | null;
  vacantUnitCount: number | null;
}

export interface PropertyListRequest {
  filters: PropertyFilters;
  limit: number;
  sort: SortSpec;
  cursor: CursorSpec | null;
  viewer: PropertyViewer;
  ownerId: string | null;
}

export interface PropertyPage {
  rows: PropertyRecord[];
  hasMore: boolean;
}

export interface PropertyFacets {
  byState: Record<string, number>;
  byType: Record<string, number>;
  byBedrooms: Record<string, number>;
}

export interface CreatePropertyInput {
  slug: string;
  title: string;
  description: string;
  listingType: ListingType;
  propertyType: PropertyType;
  ownerId: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  lga: string;
  state: string;
  latitude: number | null;
  longitude: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  toilets: number | null;
  sizeSqm: number | null;
  yearBuilt: number | null;
  amenities: string[];
  priceKobo: number;
  priceCadence: string;
  negotiable: boolean;
  createdBy: string | null;
}

export interface UpdatePropertyInput {
  title?: string;
  description?: string;
  addressLine1?: string;
  addressLine2?: string | null;
  city?: string;
  lga?: string;
  state?: string;
  bedrooms?: number | null;
  bathrooms?: number | null;
  sizeSqm?: number | null;
  amenities?: string[];
  priceKobo?: number;
  negotiable?: boolean;
  coverPhotoPublicId?: string | null;
}

export interface PropertyStore {
  create(input: CreatePropertyInput): Promise<PropertyRecord>;
  findById(id: string): Promise<PropertyRecord | null>;
  list(request: PropertyListRequest): Promise<PropertyPage>;
  update(id: string, patch: UpdatePropertyInput): Promise<PropertyRecord>;
  softDelete(id: string, at: Date): Promise<void>;
  setStatus(id: string, status: PropertyStatus, at: Date): Promise<PropertyRecord>;
  facets(
    filters: PropertyFilters,
    viewer: PropertyViewer,
    ownerId: string | null,
  ): Promise<PropertyFacets>;
  slugExists(slug: string): Promise<boolean>;
  hasActiveContract(propertyId: string): Promise<boolean>;
}

export function canSeeAllProperties(viewer: PropertyViewer): boolean {
  return (
    viewer.permissions.includes("property_update_any") ||
    viewer.permissions.includes("property_publish") ||
    viewer.permissions.includes("property_read_any")
  );
}

function visibilityCondition(viewer: PropertyViewer, ownerId: string | null): SQL | undefined {
  if (canSeeAllProperties(viewer)) return undefined;
  const published = inArray(properties.status, [...PUBLIC_PROPERTY_STATUSES]);
  if (ownerId !== null) {
    return or(published, eq(properties.ownerId, ownerId));
  }
  return published;
}

function parsePair(value: string, label: string): [number, number] {
  const parts = value.split(",").map((part) => Number(part.trim()));
  if (parts.length !== 2 || parts.some((part) => !Number.isFinite(part))) {
    throw new ValidationFailedError(`Invalid ${label}`, [
      { path: label, code: "invalid_value", message: `${label} must be "lat,lng"` },
    ]);
  }
  return [parts[0] as number, parts[1] as number];
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function buildWhere(
  filters: PropertyFilters,
  viewer: PropertyViewer,
  ownerId: string | null,
  omit?: "state" | "propertyType" | "bedrooms",
): SQL | undefined {
  const conditions: SQL[] = [isNull(properties.deletedAt)];
  const visibility = visibilityCondition(viewer, ownerId);
  if (visibility) conditions.push(visibility);

  if (omit !== "state" && filters.state) conditions.push(eq(properties.state, filters.state));
  if (filters.city) conditions.push(ilike(properties.city, filters.city));
  if (filters.lga) conditions.push(ilike(properties.lga, filters.lga));
  if (filters.listingType) conditions.push(eq(properties.listingType, filters.listingType));
  if (omit !== "propertyType" && filters.propertyType) {
    conditions.push(eq(properties.propertyType, filters.propertyType));
  }
  if (omit !== "bedrooms" && filters.bedrooms !== undefined) {
    conditions.push(eq(properties.bedrooms, filters.bedrooms));
  }
  if (filters.minPriceKobo !== undefined) {
    conditions.push(gte(properties.priceKobo, filters.minPriceKobo));
  }
  if (filters.maxPriceKobo !== undefined) {
    conditions.push(lte(properties.priceKobo, filters.maxPriceKobo));
  }
  if (filters.negotiable !== undefined)
    conditions.push(eq(properties.negotiable, filters.negotiable));
  if (filters.q) {
    const pattern = `%${escapeLike(filters.q)}%`;
    conditions.push(
      or(
        ilike(properties.title, pattern),
        ilike(properties.description, pattern),
        ilike(properties.addressLine1, pattern),
        ilike(properties.city, pattern),
      ) as SQL,
    );
  }
  if (filters.bbox) {
    const parts = filters.bbox.split(",").map((part) => Number(part.trim()));
    if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) {
      throw new ValidationFailedError("Invalid bbox", [
        {
          path: "bbox",
          code: "invalid_value",
          message: "bbox must be minLng,minLat,maxLng,maxLat",
        },
      ]);
    }
    const [minLng, minLat, maxLng, maxLat] = parts as [number, number, number, number];
    conditions.push(
      gte(properties.latitude, String(minLat)),
      lte(properties.latitude, String(maxLat)),
      gte(properties.longitude, String(minLng)),
      lte(properties.longitude, String(maxLng)),
    );
  }
  if (filters.near) {
    const [lat, lng] = parsePair(filters.near, "near");
    const radiusKm = filters.radiusKm ?? 5;
    const latDelta = radiusKm / 111.32;
    const lngDelta = radiusKm / Math.max(0.01, 111.32 * Math.cos((lat * Math.PI) / 180));
    conditions.push(
      gte(properties.latitude, String(lat - latDelta)),
      lte(properties.latitude, String(lat + latDelta)),
      gte(properties.longitude, String(lng - lngDelta)),
      lte(properties.longitude, String(lng + lngDelta)),
    );
  }
  return and(...conditions);
}

function sortValue(record: PropertyRecord, field: PropertySortField): string | number {
  switch (field) {
    case "createdAt":
      return record.createdAt.toISOString();
    case "priceKobo":
      return record.priceKobo;
    case "bedrooms":
      return record.bedrooms ?? -1;
  }
}

function matchesFilters(record: PropertyRecord, filters: PropertyFilters, omit?: string): boolean {
  if (omit !== "state" && filters.state && record.state !== filters.state) return false;
  if (filters.city && !record.city.toLowerCase().includes(filters.city.toLowerCase())) return false;
  if (filters.lga && !record.lga.toLowerCase().includes(filters.lga.toLowerCase())) return false;
  if (filters.listingType && record.listingType !== filters.listingType) return false;
  if (
    omit !== "propertyType" &&
    filters.propertyType &&
    record.propertyType !== filters.propertyType
  ) {
    return false;
  }
  if (
    omit !== "bedrooms" &&
    filters.bedrooms !== undefined &&
    record.bedrooms !== filters.bedrooms
  ) {
    return false;
  }
  if (filters.minPriceKobo !== undefined && record.priceKobo < filters.minPriceKobo) return false;
  if (filters.maxPriceKobo !== undefined && record.priceKobo > filters.maxPriceKobo) return false;
  if (filters.negotiable !== undefined && record.negotiable !== filters.negotiable) return false;
  if (filters.q) {
    const q = filters.q.toLowerCase();
    const haystack =
      `${record.title} ${record.description} ${record.addressLine1} ${record.city}`.toLowerCase();
    if (!haystack.includes(q)) return false;
  }
  return true;
}

export function visibleTo(
  record: PropertyRecord,
  viewer: PropertyViewer,
  ownerId: string | null,
): boolean {
  if (record.deletedAt !== null) return false;
  if (canSeeAllProperties(viewer)) return true;
  if ((PUBLIC_PROPERTY_STATUSES as readonly string[]).includes(record.status)) return true;
  return ownerId !== null && record.ownerId === ownerId;
}

// Drizzle column selection shared by findById and list. Unit counts are
// correlated subqueries so one page is one round trip.
const PROPERTY_SELECT = {
  id: properties.id,
  reference: properties.reference,
  slug: properties.slug,
  title: properties.title,
  description: properties.description,
  listingType: properties.listingType,
  propertyType: properties.propertyType,
  status: properties.status,
  ownerId: properties.ownerId,
  ownerDisplayName: owners.legalName,
  addressLine1: properties.addressLine1,
  addressLine2: properties.addressLine2,
  city: properties.city,
  lga: properties.lga,
  state: properties.state,
  latitude: properties.latitude,
  longitude: properties.longitude,
  bedrooms: properties.bedrooms,
  bathrooms: properties.bathrooms,
  toilets: properties.toilets,
  sizeSqm: properties.sizeSqm,
  amenities: properties.amenities,
  priceKobo: properties.priceKobo,
  priceCadence: properties.priceCadence,
  negotiable: properties.negotiable,
  coverPhotoPublicId: properties.coverPhotoPublicId,
  publishedAt: properties.publishedAt,
  createdAt: properties.createdAt,
  updatedAt: properties.updatedAt,
  deletedAt: properties.deletedAt,
  createdBy: properties.createdBy,
  unitCount:
    sql<number>`(select count(*)::int from public.units u where u.property_id = ${properties.id})`.mapWith(
      Number,
    ),
  vacantUnitCount:
    sql<number>`(select count(*)::int from public.units u where u.property_id = ${properties.id} and u.status = 'vacant')`.mapWith(
      Number,
    ),
} as const;

function numeric(value: string | number | null): number | null {
  if (value === null) return null;
  return typeof value === "number" ? value : Number(value);
}

interface PropertyRow {
  id: string;
  reference: string;
  slug: string;
  title: string;
  description: string;
  listingType: ListingType;
  propertyType: PropertyType;
  status: PropertyStatus;
  ownerId: string;
  ownerDisplayName: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  lga: string;
  state: string;
  latitude: string | null;
  longitude: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  toilets: number | null;
  sizeSqm: string | null;
  amenities: string[];
  priceKobo: number;
  priceCadence: string;
  negotiable: boolean;
  coverPhotoPublicId: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  createdBy: string | null;
  unitCount: number | null;
  vacantUnitCount: number | null;
}

function toRecord(row: PropertyRow): PropertyRecord {
  return {
    ...row,
    latitude: numeric(row.latitude),
    longitude: numeric(row.longitude),
    sizeSqm: numeric(row.sizeSqm),
  };
}

function orderFor(sort: SortSpec) {
  const direction = sort.ascending ? asc : desc;
  switch (sort.field) {
    case "createdAt":
      return [direction(properties.createdAt), direction(properties.id)];
    case "priceKobo":
      return [direction(properties.priceKobo), direction(properties.id)];
    case "bedrooms":
      return [direction(properties.bedrooms), direction(properties.id)];
  }
}

function keysetCondition(sort: SortSpec, cursor: CursorSpec): SQL | undefined {
  const ascending = sort.ascending;
  switch (sort.field) {
    case "createdAt": {
      const value = new Date(cursor.value);
      return ascending
        ? or(
            gt(properties.createdAt, value),
            and(eq(properties.createdAt, value), gt(properties.id, cursor.id)),
          )
        : or(
            lt(properties.createdAt, value),
            and(eq(properties.createdAt, value), lt(properties.id, cursor.id)),
          );
    }
    case "priceKobo": {
      const value = Number(cursor.value);
      return ascending
        ? or(
            gt(properties.priceKobo, value),
            and(eq(properties.priceKobo, value), gt(properties.id, cursor.id)),
          )
        : or(
            lt(properties.priceKobo, value),
            and(eq(properties.priceKobo, value), lt(properties.id, cursor.id)),
          );
    }
    case "bedrooms": {
      const value = Number(cursor.value);
      return ascending
        ? or(
            gt(properties.bedrooms, value),
            and(eq(properties.bedrooms, value), gt(properties.id, cursor.id)),
          )
        : or(
            lt(properties.bedrooms, value),
            and(eq(properties.bedrooms, value), lt(properties.id, cursor.id)),
          );
    }
  }
}

export function postgresPropertyStore(db: PostgresJsDatabase): PropertyStore {
  return {
    async create(input) {
      const inserted = await db
        .insert(properties)
        .values({
          reference: sql`null`,
          slug: input.slug,
          title: input.title,
          description: input.description,
          listingType: input.listingType,
          propertyType: input.propertyType,
          status: "draft",
          ownerId: input.ownerId,
          addressLine1: input.addressLine1,
          addressLine2: input.addressLine2,
          city: input.city,
          lga: input.lga,
          state: input.state,
          latitude: input.latitude === null ? null : String(input.latitude),
          longitude: input.longitude === null ? null : String(input.longitude),
          bedrooms: input.bedrooms,
          bathrooms: input.bathrooms,
          toilets: input.toilets,
          sizeSqm: input.sizeSqm === null ? null : String(input.sizeSqm),
          yearBuilt: input.yearBuilt,
          amenities: input.amenities,
          priceKobo: input.priceKobo,
          priceCadence: input.priceCadence,
          negotiable: input.negotiable,
          createdBy: input.createdBy,
        })
        .returning({ id: properties.id });
      const row = inserted[0];
      if (!row) throw new Error("property insert returned no row");
      const record = await this.findById(row.id);
      if (!record) throw new Error("property disappeared after insert");
      return record;
    },

    async findById(id) {
      const rows = await db
        .select(PROPERTY_SELECT)
        .from(properties)
        .leftJoin(owners, eq(properties.ownerId, owners.id))
        .where(and(eq(properties.id, id), isNull(properties.deletedAt)))
        .limit(1);
      const row = rows[0];
      return row ? toRecord(row as unknown as PropertyRow) : null;
    },

    async list(request) {
      const conditions: SQL[] = [];
      const where = buildWhere(request.filters, request.viewer, request.ownerId);
      if (where) conditions.push(where);
      const keyset = request.cursor ? keysetCondition(request.sort, request.cursor) : undefined;
      if (keyset) conditions.push(keyset);
      const rows = await db
        .select(PROPERTY_SELECT)
        .from(properties)
        .leftJoin(owners, eq(properties.ownerId, owners.id))
        .where(and(...conditions))
        .orderBy(...orderFor(request.sort))
        .limit(request.limit + 1);
      const hasMore = rows.length > request.limit;
      return {
        rows: (hasMore ? rows.slice(0, request.limit) : rows).map((row) =>
          toRecord(row as unknown as PropertyRow),
        ),
        hasMore,
      };
    },

    async update(id, patch) {
      const values: Partial<typeof properties.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (patch.title !== undefined) values.title = patch.title;
      if (patch.description !== undefined) values.description = patch.description;
      if (patch.addressLine1 !== undefined) values.addressLine1 = patch.addressLine1;
      if (patch.addressLine2 !== undefined) values.addressLine2 = patch.addressLine2;
      if (patch.city !== undefined) values.city = patch.city;
      if (patch.lga !== undefined) values.lga = patch.lga;
      if (patch.state !== undefined) values.state = patch.state;
      if (patch.bedrooms !== undefined) values.bedrooms = patch.bedrooms;
      if (patch.bathrooms !== undefined) values.bathrooms = patch.bathrooms;
      if (patch.sizeSqm !== undefined) {
        values.sizeSqm = patch.sizeSqm === null ? null : String(patch.sizeSqm);
      }
      if (patch.amenities !== undefined) values.amenities = patch.amenities;
      if (patch.priceKobo !== undefined) values.priceKobo = patch.priceKobo;
      if (patch.negotiable !== undefined) values.negotiable = patch.negotiable;
      if (patch.coverPhotoPublicId !== undefined) {
        values.coverPhotoPublicId = patch.coverPhotoPublicId;
      }
      await db.update(properties).set(values).where(eq(properties.id, id));
      const record = await this.findById(id);
      if (!record) throw new Error("property not found after update");
      return record;
    },

    async softDelete(id, at) {
      await db
        .update(properties)
        .set({ deletedAt: at, updatedAt: at })
        .where(eq(properties.id, id));
    },

    async setStatus(id, status, at) {
      const values: Partial<typeof properties.$inferInsert> = { status, updatedAt: at };
      if (status === "published") values.publishedAt = at;
      if (status === "withdrawn") values.withdrawnAt = at;
      await db.update(properties).set(values).where(eq(properties.id, id));
      const record = await this.findById(id);
      if (!record) throw new Error("property not found after status change");
      return record;
    },

    async facets(filters, viewer, ownerId) {
      const [stateRows, typeRows, bedroomRows] = await Promise.all([
        db
          .select({ key: properties.state, n: count() })
          .from(properties)
          .where(buildWhere(filters, viewer, ownerId, "state"))
          .groupBy(properties.state),
        db
          .select({ key: properties.propertyType, n: count() })
          .from(properties)
          .where(buildWhere(filters, viewer, ownerId, "propertyType"))
          .groupBy(properties.propertyType),
        db
          .select({ key: properties.bedrooms, n: count() })
          .from(properties)
          .where(buildWhere(filters, viewer, ownerId, "bedrooms"))
          .groupBy(properties.bedrooms),
      ]);
      const asCounts = <T extends string | number | null>(rows: { key: T; n: number }[]) =>
        Object.fromEntries(
          rows.map((row) => [row.key === null ? "unknown" : String(row.key), Number(row.n)]),
        ) as Record<string, number>;
      return {
        byState: asCounts(stateRows),
        byType: asCounts(typeRows),
        byBedrooms: asCounts(bedroomRows),
      };
    },

    async slugExists(slug) {
      const rows = await db
        .select({ id: properties.id })
        .from(properties)
        .where(eq(properties.slug, slug))
        .limit(1);
      return rows.length > 0;
    },

    async hasActiveContract(propertyId) {
      const rows = await db
        .select({ id: contracts.id })
        .from(contracts)
        .where(
          and(
            eq(contracts.propertyId, propertyId),
            inArray(contracts.status, ["active", "suspended"]),
          ),
        )
        .limit(1);
      return rows.length > 0;
    },
  };
}

interface MemoryPropertyStore extends PropertyStore {
  records: PropertyRecord[];
  setActiveContract(propertyId: string): void;
  seed(record: Partial<PropertyRecord> & Pick<PropertyRecord, "ownerId">): PropertyRecord;
}

export function memoryPropertyStore(
  options: {
    records?: (Partial<PropertyRecord> & Pick<PropertyRecord, "ownerId">)[];
    ownerNames?: Record<string, string>;
  } = {},
): MemoryPropertyStore {
  const records: PropertyRecord[] = [];
  const activeContracts = new Set<string>();
  let sequence = 1000;

  const store: MemoryPropertyStore = {
    records,
    setActiveContract(propertyId) {
      activeContracts.add(propertyId);
    },
    seed(partial) {
      const now = new Date();
      const record: PropertyRecord = {
        id: partial.id ?? randomUUID(),
        reference: formatReference("property", ++sequence),
        slug: partial.slug ?? `property-${records.length + 1}`,
        title: partial.title ?? "Test property",
        description: partial.description ?? "",
        listingType: partial.listingType ?? "rent",
        propertyType: partial.propertyType ?? "flat",
        status: partial.status ?? "draft",
        ownerId: partial.ownerId,
        ownerDisplayName:
          partial.ownerDisplayName ?? options.ownerNames?.[partial.ownerId] ?? "Test Owner",
        addressLine1: partial.addressLine1 ?? "1 Test Street",
        addressLine2: partial.addressLine2 ?? null,
        city: partial.city ?? "Lekki",
        lga: partial.lga ?? "Eti-Osa",
        state: partial.state ?? "Lagos",
        latitude: partial.latitude ?? null,
        longitude: partial.longitude ?? null,
        bedrooms: partial.bedrooms ?? 2,
        bathrooms: partial.bathrooms ?? 2,
        toilets: partial.toilets ?? null,
        sizeSqm: partial.sizeSqm ?? null,
        amenities: partial.amenities ?? [],
        priceKobo: partial.priceKobo ?? 50_000_000,
        priceCadence: partial.priceCadence ?? "year",
        negotiable: partial.negotiable ?? false,
        coverPhotoPublicId: partial.coverPhotoPublicId ?? null,
        publishedAt: partial.publishedAt ?? null,
        createdAt: partial.createdAt ?? now,
        updatedAt: partial.updatedAt ?? now,
        deletedAt: partial.deletedAt ?? null,
        createdBy: partial.createdBy ?? null,
        unitCount: partial.unitCount ?? 0,
        vacantUnitCount: partial.vacantUnitCount ?? 0,
      };
      records.push(record);
      return record;
    },
    async create(input) {
      return store.seed({
        slug: input.slug,
        title: input.title,
        description: input.description,
        listingType: input.listingType,
        propertyType: input.propertyType,
        ownerId: input.ownerId,
        addressLine1: input.addressLine1,
        addressLine2: input.addressLine2,
        city: input.city,
        lga: input.lga,
        state: input.state,
        latitude: input.latitude,
        longitude: input.longitude,
        bedrooms: input.bedrooms,
        bathrooms: input.bathrooms,
        toilets: input.toilets,
        sizeSqm: input.sizeSqm,
        amenities: input.amenities,
        priceKobo: input.priceKobo,
        priceCadence: input.priceCadence,
        negotiable: input.negotiable,
        createdBy: input.createdBy,
      });
    },
    async findById(id) {
      return records.find((record) => record.id === id && record.deletedAt === null) ?? null;
    },
    async list(request) {
      const sorted = records
        .filter((record) => visibleTo(record, request.viewer, request.ownerId))
        .filter((record) => matchesFilters(record, request.filters))
        .sort((a, b) => {
          const av = sortValue(a, request.sort.field);
          const bv = sortValue(b, request.sort.field);
          if (av < bv) return request.sort.ascending ? -1 : 1;
          if (av > bv) return request.sort.ascending ? 1 : -1;
          return request.sort.ascending ? a.id.localeCompare(b.id) : b.id.localeCompare(a.id);
        });

      let after = sorted;
      if (request.cursor) {
        const cursor = request.cursor;
        const cursorValue = cursor.value;
        after = sorted.filter((record) => {
          const value = sortValue(record, request.sort.field);
          if (value === cursorValue) {
            return request.sort.ascending ? record.id > cursor.id : record.id < cursor.id;
          }
          return request.sort.ascending ? value > cursorValue : value < cursorValue;
        });
      }
      const rows = after.slice(0, request.limit + 1);
      return { rows: rows.slice(0, request.limit), hasMore: rows.length > request.limit };
    },
    async update(id, patch) {
      const record = records.find((row) => row.id === id);
      if (!record) throw new Error("property not found");
      for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined) (record as unknown as Record<string, unknown>)[key] = value;
      }
      record.updatedAt = new Date();
      return record;
    },
    async softDelete(id, at) {
      const record = records.find((row) => row.id === id);
      if (record) {
        record.deletedAt = at;
        record.updatedAt = at;
      }
    },
    async setStatus(id, status, at) {
      const record = records.find((row) => row.id === id);
      if (!record) throw new Error("property not found");
      record.status = status;
      record.updatedAt = at;
      if (status === "published") record.publishedAt = at;
      return record;
    },
    async facets(filters, viewer, ownerId) {
      const visible = records.filter((record) => visibleTo(record, viewer, ownerId));
      const tally = (values: string[]) =>
        values.reduce<Record<string, number>>((acc, value) => {
          acc[value] = (acc[value] ?? 0) + 1;
          return acc;
        }, {});
      return {
        byState: tally(
          visible
            .filter((record) => matchesFilters(record, filters, "state"))
            .map((record) => record.state),
        ),
        byType: tally(
          visible
            .filter((record) => matchesFilters(record, filters, "propertyType"))
            .map((record) => record.propertyType),
        ),
        byBedrooms: tally(
          visible
            .filter((record) => matchesFilters(record, filters, "bedrooms"))
            .map((record) => (record.bedrooms === null ? "unknown" : String(record.bedrooms))),
        ),
      };
    },
    async slugExists(slug) {
      return records.some((record) => record.slug === slug);
    },
    async hasActiveContract(propertyId) {
      return activeContracts.has(propertyId);
    },
  };
  for (const partial of options.records ?? []) store.seed(partial);
  return store;
}
