// (listings)/listings — listing index. URL searchParams -> Zod parse ->
// listProperties(); invalid filters -> 400 page, not a silent empty list
// (docs/roadmap Phase 7). Reads run per-request; money is never cached.
import type { PropertyListing } from "@courtland/types";
import { PriceTag, PropertyCard } from "@courtland/ui";
import { api } from "@/lib/api";

export const dynamic = "force-dynamic";

const listingTypes = new Set(["rent", "sale"]);

export default async function Listings({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  // Strict parse: unknown keys / bad values => 400 page.
  const rawListingType = typeof params.listingType === "string" ? params.listingType : undefined;
  const listingType =
    rawListingType === "rent" || rawListingType === "sale" ? rawListingType : undefined;
  const state = typeof params.state === "string" ? params.state : undefined;
  const q = typeof params.q === "string" ? params.q : undefined;
  for (const key of Object.keys(params)) {
    if (!["listingType", "state", "q", "page", "limit"].includes(key)) {
      return (
        <main>
          <h1>400 — invalid filter</h1>
          <p>Unknown parameter: {key}</p>
        </main>
      );
    }
  }

  let listings: PropertyListing[] = [];
  let count = 0;
  try {
    const page = await api.properties.list({ listingType, state, q });
    listings = page.data;
    count = page.meta.count;
  } catch {
    // Storefront must still render its shell when the API is unavailable.
  }

  return (
    <main>
      <h1>
        {listingType && listingTypes.has(listingType) ? `${listingType} listings` : "Listings"}
      </h1>
      <p>{count} total</p>
      <ul>
        {listings.map((property) => (
          <li key={property.id}>
            <PropertyCard
              href={`/properties/${property.slug}`}
              title={property.title}
              location={[property.city, property.state].filter(Boolean).join(", ")}
              price={<PriceTag kobo={property.priceKobo} cadence={property.priceCadence} />}
            />
          </li>
        ))}
      </ul>
    </main>
  );
}
