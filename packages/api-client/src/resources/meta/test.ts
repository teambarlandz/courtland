import { PropertyFilters } from "@courtland/types";
import { describe, expect, it } from "vitest";
import { propertyFilterKeys, propertySortKeys } from "../meta.ts";

describe("meta vocabulary", () => {
  it("exports every filter the server parses", () => {
    expect([...propertyFilterKeys].sort()).toEqual(Object.keys(PropertyFilters.shape).sort());
  });

  it("offers a sort for the default and the two price-sensitive columns", () => {
    expect(propertySortKeys).toContain("-createdAt");
    expect(propertySortKeys).toContain("priceKobo");
    expect(new Set(propertySortKeys).size).toBe(propertySortKeys.length);
  });
});
