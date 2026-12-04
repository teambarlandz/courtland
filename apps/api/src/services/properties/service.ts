// services/properties/service.ts — property lifecycle orchestration. Stores
// are injected so route tests run without Postgres; server.ts wires the
// Drizzle implementations. Every method authorises before it writes.
import { altTextProblem } from "@courtland/media";
import type {
  PropertyCreate,
  PropertyListing,
  PropertyMedia,
  PropertyUpdate,
} from "@courtland/types";
import { slugify } from "@courtland/utils";
import { publicIdBelongsToProperty } from "../../integrations/imagekit/images.ts";
import {
  BusinessRuleError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationFailedError,
} from "../../lib/errors.ts";
import type { ReqAuth } from "../../middleware/auth.ts";
import type { OwnerService } from "../owners/registration.ts";
import { encodeCursor, type ListPropertiesInput, parseListQuery } from "../search/queryParser.ts";
import {
  type MediaCreateInput,
  type MediaUpdateInput,
  type PropertyMediaRecord,
  type PropertyMediaStore,
  toPropertyMedia,
} from "./media.ts";
import { type PropertyAction, transitionFor } from "./publish.ts";
import {
  canSeeAllProperties,
  type PropertyFacets,
  type PropertyRecord,
  type PropertyStore,
  type PropertyViewer,
  visibleTo,
} from "./queries.ts";

interface PropertyServiceDeps {
  store: PropertyStore;
  media: PropertyMediaStore;
  owners: OwnerService;
  now?: () => Date;
}

export interface PropertyPageResult {
  data: PropertyListing[];
  meta: { nextCursor: string | null; hasMore: boolean; count: number };
}

function toPropertyListing(record: PropertyRecord): PropertyListing {
  return {
    id: record.id,
    reference: record.reference,
    slug: record.slug,
    title: record.title,
    listingType: record.listingType,
    propertyType: record.propertyType,
    status: record.status,
    addressLine1: record.addressLine1,
    city: record.city,
    lga: record.lga,
    state: record.state,
    latitude: record.latitude,
    longitude: record.longitude,
    bedrooms: record.bedrooms,
    bathrooms: record.bathrooms,
    sizeSqm: record.sizeSqm,
    amenities: record.amenities,
    priceKobo: record.priceKobo,
    priceCadence: record.priceCadence,
    negotiable: record.negotiable,
    coverPhotoPublicId: record.coverPhotoPublicId,
    publishedAt: record.publishedAt?.toISOString() ?? null,
    ownerDisplayName: record.ownerDisplayName,
    unitCount: record.unitCount,
    vacantUnitCount: record.vacantUnitCount,
  };
}

function viewerOf(actor: ReqAuth | undefined, ownerId: string | null): PropertyViewer {
  return {
    userId: actor?.userId ?? null,
    permissions: actor?.permissions ?? [],
    ownerId,
  };
}

export interface PropertyService {
  list(input: ListPropertiesInput, actor?: ReqAuth): Promise<PropertyPageResult>;
  facets(input: ListPropertiesInput, actor?: ReqAuth): Promise<PropertyFacets>;
  get(id: string, actor?: ReqAuth): Promise<PropertyListing>;
  assertCanEdit(id: string, actor: ReqAuth): Promise<PropertyRecord>;
  create(actor: ReqAuth, input: PropertyCreate): Promise<PropertyListing>;
  update(id: string, actor: ReqAuth, patch: PropertyUpdate): Promise<PropertyListing>;
  remove(id: string, actor: ReqAuth): Promise<void>;
  transition(
    id: string,
    action: PropertyAction,
    actor: ReqAuth,
  ): Promise<{ id: string; status: string }>;
  mediaList(propertyId: string, actor?: ReqAuth): Promise<PropertyMedia[]>;
  mediaAdd(propertyId: string, actor: ReqAuth, input: MediaCreateInput): Promise<PropertyMedia>;
  mediaUpdate(
    propertyId: string,
    mediaId: string,
    actor: ReqAuth,
    patch: MediaUpdateInput,
  ): Promise<PropertyMedia>;
  mediaRemove(propertyId: string, mediaId: string, actor: ReqAuth): Promise<void>;
  mediaReorder(
    propertyId: string,
    orderedPublicIds: string[],
    actor: ReqAuth,
  ): Promise<PropertyMedia[]>;
}

export function createPropertyService(deps: PropertyServiceDeps): PropertyService {
  const now = deps.now ?? (() => new Date());

  async function ownerIdFor(actor: ReqAuth | undefined): Promise<string | null> {
    if (!actor) return null;
    const owner = await deps.owners.findForUser(actor.userId);
    return owner?.id ?? null;
  }

  async function readableRecord(id: string, actor: ReqAuth | undefined): Promise<PropertyRecord> {
    const record = await deps.store.findById(id);
    if (!record) throw new NotFoundError("Property not found");
    const ownerId = await ownerIdFor(actor);
    if (!visibleTo(record, viewerOf(actor, ownerId), ownerId)) {
      throw new NotFoundError("Property not found");
    }
    return record;
  }

  async function editableRecord(id: string, actor: ReqAuth): Promise<PropertyRecord> {
    const record = await deps.store.findById(id);
    if (!record) throw new NotFoundError("Property not found");
    const ownerId = await ownerIdFor(actor);
    const viewer = viewerOf(actor, ownerId);
    if (canSeeAllProperties(viewer)) return record;
    if (ownerId !== null && record.ownerId === ownerId) return record;
    if (!visibleTo(record, viewer, ownerId)) throw new NotFoundError("Property not found");
    throw new ForbiddenError("You do not own this property");
  }

  function assertPatch(patch: PropertyUpdate): void {
    const nonNullable: [string, unknown][] = [
      ["title", patch.title],
      ["description", patch.description],
      ["addressLine1", patch.addressLine1],
      ["city", patch.city],
      ["lga", patch.lga],
      ["state", patch.state],
      ["priceKobo", patch.priceKobo],
      ["negotiable", patch.negotiable],
    ];
    for (const [field, value] of nonNullable) {
      if (value === null) {
        throw new ValidationFailedError(`${field} cannot be null`, [
          { path: field, code: "invalid_type", message: `${field} is not nullable` },
        ]);
      }
    }
  }

  return {
    async list(input, actor) {
      const { filters, limit, sort, cursor } = parseListQuery(input);
      const ownerId = await ownerIdFor(actor);
      const page = await deps.store.list({
        filters,
        limit,
        sort,
        cursor,
        viewer: viewerOf(actor, ownerId),
        ownerId,
      });
      const last = page.rows.at(-1);
      const nextCursor =
        page.hasMore && last
          ? encodeCursor(
              sort.field,
              sort.field === "createdAt"
                ? last.createdAt.toISOString()
                : sort.field === "priceKobo"
                  ? last.priceKobo
                  : (last.bedrooms ?? -1),
              last.id,
            )
          : null;
      return {
        data: page.rows.map(toPropertyListing),
        meta: { nextCursor, hasMore: page.hasMore, count: page.rows.length },
      };
    },

    async facets(input, actor) {
      const { filters } = parseListQuery(input);
      const ownerId = await ownerIdFor(actor);
      return deps.store.facets(filters, viewerOf(actor, ownerId), ownerId);
    },

    async get(id, actor) {
      return toPropertyListing(await readableRecord(id, actor));
    },

    assertCanEdit(id, actor) {
      return editableRecord(id, actor);
    },

    async create(actor, input) {
      const ownerId = await ownerIdFor(actor);
      if (ownerId === null) {
        throw new ValidationFailedError("Register an owner profile before creating a property", [
          { path: "ownerId", code: "required", message: "no owner profile for this user" },
        ]);
      }
      let root: string;
      try {
        root = slugify(input.title);
      } catch {
        root = "property";
      }
      let slug = root;
      let suffix = 2;
      while (await deps.store.slugExists(slug)) {
        slug = `${root}-${suffix}`;
        suffix += 1;
      }
      const record = await deps.store.create({
        slug,
        title: input.title,
        description: input.description,
        listingType: input.listingType,
        propertyType: input.propertyType,
        ownerId,
        addressLine1: input.addressLine1,
        addressLine2: input.addressLine2 ?? null,
        city: input.city,
        lga: input.lga,
        state: input.state,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
        bedrooms: input.bedrooms ?? null,
        bathrooms: input.bathrooms ?? null,
        toilets: input.toilets ?? null,
        sizeSqm: input.sizeSqm ?? null,
        yearBuilt: input.yearBuilt ?? null,
        amenities: input.amenities,
        priceKobo: input.priceKobo,
        priceCadence: input.priceCadence,
        negotiable: input.negotiable,
        createdBy: actor.userId,
      });
      return toPropertyListing(record);
    },

    async update(id, actor, patch) {
      await editableRecord(id, actor);
      if (Object.keys(patch).length === 0) {
        return toPropertyListing(await readableRecord(id, actor));
      }
      assertPatch(patch);
      const record = await deps.store.update(id, {
        title: patch.title ?? undefined,
        description: patch.description ?? undefined,
        addressLine1: patch.addressLine1 ?? undefined,
        addressLine2: patch.addressLine2,
        city: patch.city ?? undefined,
        lga: patch.lga ?? undefined,
        state: patch.state ?? undefined,
        bedrooms: patch.bedrooms,
        bathrooms: patch.bathrooms,
        sizeSqm: patch.sizeSqm,
        amenities: patch.amenities ?? undefined,
        priceKobo: patch.priceKobo ?? undefined,
        negotiable: patch.negotiable ?? undefined,
        coverPhotoPublicId: patch.coverPhotoPublicId,
      });
      return toPropertyListing(record);
    },

    async remove(id, actor) {
      if (!actor.permissions.includes("property_delete")) {
        throw new ForbiddenError("Requires permission: property_delete");
      }
      const record = await deps.store.findById(id);
      if (!record) throw new NotFoundError("Property not found");
      if (await deps.store.hasActiveContract(id)) {
        throw new ConflictError("A property with an active contract cannot be deleted");
      }
      await deps.store.softDelete(id, now());
    },

    async transition(id, action, actor) {
      if (action === "publish" || action === "reject") {
        if (!actor.permissions.includes("property_publish")) {
          throw new ForbiddenError("Requires permission: property_publish");
        }
      } else {
        await editableRecord(id, actor);
      }
      const record = await deps.store.findById(id);
      if (!record) throw new NotFoundError("Property not found");
      const next = transitionFor(record.status, action);
      if (action === "publish") {
        const media = await deps.media.list(id);
        const cover =
          media.find((item) => item.isCover) ??
          media.find((item) => item.publicId === record.coverPhotoPublicId);
        if (cover) {
          const problem = altTextProblem(cover.altText);
          if (problem) {
            throw new BusinessRuleError(`Cover media ${cover.id} is not publishable: ${problem}`);
          }
        }
      }
      const updated = await deps.store.setStatus(id, next, now());
      return { id: updated.id, status: updated.status };
    },

    async mediaList(propertyId, actor) {
      await readableRecord(propertyId, actor);
      return (await deps.media.list(propertyId)).map(toPropertyMedia);
    },

    async mediaAdd(propertyId, actor, input) {
      await editableRecord(propertyId, actor);
      if (!publicIdBelongsToProperty(input.publicId, propertyId)) {
        throw new ValidationFailedError("publicId is not in this property's upload folder", [
          {
            path: "publicId",
            code: "invalid_value",
            message: "the asset must be uploaded with this property's ticket",
          },
        ]);
      }
      const count = await deps.media.count(propertyId);
      if (count >= 30) {
        throw new ConflictError("A property may have at most 30 media items");
      }
      const isCover = input.isCover || count === 0;
      const record = await deps.media.add(propertyId, { ...input, isCover });
      if (isCover) {
        await deps.store.update(propertyId, { coverPhotoPublicId: record.publicId });
      }
      return toPropertyMedia(record);
    },

    async mediaUpdate(propertyId, mediaId, actor, patch) {
      await editableRecord(propertyId, actor);
      const before = (await deps.media.list(propertyId)).find((item) => item.id === mediaId);
      if (!before) throw new NotFoundError("Media not found");
      const record = await deps.media.update(propertyId, mediaId, patch);
      if (patch.isCover === true) {
        await deps.store.update(propertyId, { coverPhotoPublicId: record.publicId });
      } else if (patch.isCover === false && before.isCover) {
        await deps.store.update(propertyId, { coverPhotoPublicId: null });
      }
      return toPropertyMedia(record);
    },

    async mediaRemove(propertyId, mediaId, actor) {
      await editableRecord(propertyId, actor);
      const before = (await deps.media.list(propertyId)).find((item) => item.id === mediaId);
      if (!before) throw new NotFoundError("Media not found");
      await deps.media.remove(propertyId, mediaId);
      if (before.isCover) {
        await deps.store.update(propertyId, { coverPhotoPublicId: null });
      }
    },

    async mediaReorder(propertyId, orderedPublicIds, actor) {
      await editableRecord(propertyId, actor);
      const current = new Set((await deps.media.list(propertyId)).map((item) => item.publicId));
      const requested = new Set(orderedPublicIds);
      if (
        current.size !== requested.size ||
        [...current].some((publicId) => !requested.has(publicId))
      ) {
        throw new ValidationFailedError(
          "orderedPublicIds must contain every current media item exactly once",
          [
            {
              path: "orderedPublicIds",
              code: "invalid_value",
              message: "the set must equal the property's current media set",
            },
          ],
        );
      }
      const rows: PropertyMediaRecord[] = await deps.media.reorder(propertyId, orderedPublicIds);
      return rows.map(toPropertyMedia);
    },
  };
}
