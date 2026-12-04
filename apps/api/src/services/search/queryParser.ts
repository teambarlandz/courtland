// services/search/queryParser.ts — turns listing query params into a typed,
// allow-listed query (docs/08 §9). Sort names never reach SQL directly: a
// closed map turns one of three names into a Drizzle column and direction.
// Unknown keys are 422 validation_failed, not a silently ignored sort.
import { PropertyFilters } from "@courtland/types";
import { z } from "zod";
import { ValidationFailedError } from "../../lib/errors.ts";

export const PROPERTY_SORT_FIELDS = ["createdAt", "priceKobo", "bedrooms"] as const;
export type PropertySortField = (typeof PROPERTY_SORT_FIELDS)[number];

export interface SortSpec {
  field: PropertySortField;
  ascending: boolean;
}

export interface CursorSpec {
  field: PropertySortField;
  value: string | number;
  id: string;
}

type PropertyFilterValues = z.infer<typeof PropertyFilters>;

const ListPropertiesQuery = z
  .strictObject({
    ...PropertyFilters.shape,
    limit: z.coerce.number().int().min(1).max(100).default(24),
    cursor: z.string().min(1).optional(),
    sort: z.string().min(1).optional(),
  })
  .refine(
    (query) =>
      query.minPriceKobo === undefined ||
      query.maxPriceKobo === undefined ||
      query.minPriceKobo <= query.maxPriceKobo,
    { message: "minPriceKobo must not exceed maxPriceKobo", path: ["minPriceKobo"] },
  );

export type ListPropertiesInput = z.infer<typeof ListPropertiesQuery>;

export { ListPropertiesQuery };

function parseSort(sort: string | undefined): SortSpec {
  const raw = sort ?? "-createdAt";
  const ascending = !raw.startsWith("-");
  const field = ascending ? raw : raw.slice(1);
  if (!(PROPERTY_SORT_FIELDS as readonly string[]).includes(field)) {
    throw new ValidationFailedError(
      `Unknown sort key: ${field}. Allowed: ${PROPERTY_SORT_FIELDS.join(", ")}`,
      [
        {
          path: "sort",
          code: "invalid_value",
          message: `sort must be one of ${PROPERTY_SORT_FIELDS.map((f) => `-${f}`).join(", ")}`,
        },
      ],
    );
  }
  return { field: field as PropertySortField, ascending };
}

export function encodeCursor(field: PropertySortField, value: string | number, id: string): string {
  return Buffer.from(JSON.stringify({ f: field, v: value, id }), "utf8").toString("base64url");
}

function decodeCursor(cursor: string | undefined, field: PropertySortField): CursorSpec | null {
  if (cursor === undefined) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      f?: unknown;
      v?: unknown;
      id?: unknown;
    };
    if (
      parsed.f !== field ||
      (typeof parsed.v !== "string" && typeof parsed.v !== "number") ||
      typeof parsed.id !== "string" ||
      parsed.id.length === 0
    ) {
      throw new Error("cursor shape mismatch");
    }
    return { field, value: parsed.v, id: parsed.id };
  } catch {
    throw new ValidationFailedError("Invalid cursor", [
      { path: "cursor", code: "invalid_value", message: "cursor does not match this sort" },
    ]);
  }
}

export function parseListQuery(input: ListPropertiesInput): {
  filters: PropertyFilterValues;
  limit: number;
  sort: SortSpec;
  cursor: CursorSpec | null;
} {
  const { limit, cursor, sort, ...filterValues } = input;
  const parsedSort = parseSort(sort);
  return {
    filters: PropertyFilters.parse(filterValues),
    limit,
    sort: parsedSort,
    cursor: decodeCursor(cursor, parsedSort.field),
  };
}
