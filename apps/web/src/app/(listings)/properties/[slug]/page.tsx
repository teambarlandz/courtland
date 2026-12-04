// (listings)/properties/[slug] — detail. NOTE: api-client `properties.get`
// takes a property *id* (docs/08 GET /v1/properties/{id}); slug-route resolution
// needs a by-slug read or a list filter, flagged for Phase 7 polish. Renders a
// shell when the API is unavailable.
import { Gallery } from "@courtland/ui";
import { api } from "@/lib/api";
import { priceLabel } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function PropertyDetail({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let title = slug;
  let price: string | null = null;
  try {
    const match = (await api.properties.list({ q: slug })).data.find((p) => p.slug === slug);
    if (match) {
      title = match.title;
      price = priceLabel(match.priceKobo, match.priceCadence);
    }
  } catch {
    // render shell
  }
  return (
    <main>
      <h1>{title}</h1>
      {price ? <p>{price}</p> : null}
      <Gallery images={[]} />
    </main>
  );
}
