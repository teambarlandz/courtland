// (listings)/listings/[listingType] — rent or sale.
import type { PropertyListing } from "@courtland/types";
import { notFound } from "next/navigation";
import { api } from "@/lib/api";
import { priceLabel } from "@/lib/format";

export const dynamic = "force-dynamic";

const LISTING_TYPES = new Set(["rent", "sale"]);

export default async function ListingType({
  params,
}: {
  params: Promise<{ listingType: string }>;
}) {
  const { listingType } = await params;
  if (!LISTING_TYPES.has(listingType)) notFound();
  let listings: PropertyListing[] = [];
  try {
    const page = await api.properties.list({ listingType: listingType as "rent" | "sale" });
    listings = page.data;
  } catch {
    // render shell when API unavailable
  }
  return (
    <main>
      <h1>{listingType === "rent" ? "Rentals" : "For sale"}</h1>
      <ul>
        {listings.map((property) => (
          <li key={property.id}>
            <a href={`/properties/${property.slug}`}>
              {property.title} — {priceLabel(property.priceKobo, property.priceCadence)}
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
