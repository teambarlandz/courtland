# ADR 0021: ImageKit for media and documents, with direct browser upload

- Status: Accepted (supersedes [ADR-0012](./0012-cloudinary.md))
- Date: 2026-12-04
- Deciders: Lead developer

## Context

Courtland stores property photographs and video, floor plans, signed agreements, receipts, statements, and
identity documents. The requirements are different per type: images need transformations and fast delivery;
documents need private access and short-lived signed URLs; everything needs an audit trail of who read what.

Volumes are modest: around 2,000 properties with 12 photographs each, growing slowly.

## Decision

**ImageKit** for all file bytes, both images and raw documents. Postgres holds metadata only.

| Concern | Implementation |
|---|---|
| Upload path | Browser to ImageKit directly, via a server-signed upload ticket scoped to a folder and a token window |
| Metadata | `property_media` and `documents` rows, RLS-protected |
| Image delivery | Named transformations: `card_sm`, `card_md`, `card_lg`, `hero`, `gallery_full`, `thumb`, `avatar`, `avatar_sm`, `blurhash`, `doc_preview` |
| Private files | Signed URLs, 5-minute expiry, minted after an RLS-scoped read, with a `document_access_log` row |
| Format negotiation | `f_auto` so WebP or AVIF is served where supported |
| Bytes never through the API | The API mints signatures and reads rows; it does not proxy files |

The upload ticket carries `token`, `signature`, `expire`, `publicKey`, `folder`, `resourceType` and `maxBytes`.
The signature is the HMAC-SHA1 of `token + expire`, keyed with the private API key and returned as lowercase hex;
the token is a UUID and the expiry defaults to 40 minutes, inside ImageKit's one-hour window.

## Alternatives considered

**Keep Cloudinary.** Rejected. The December 2026 port moved the media stack from Cloudinary to ImageKit after
reviewing the free tiers: Cloudinary Free shared 25 credits per month across three users, while ImageKit's
Forever Free plan offers 20 GB bandwidth, 3 GB DAM storage and 500 video units. At Courtland's launch volume
(ImageKit) the plan headroom is roughly 1.5x; at Cloudinary's the shared-credit model made the cost curve
opaque before any usage existed.

**Supabase Storage.** Rejected. It works and shares a bill with the database, but it lacks the transformation
pipeline, which is the main reason for the provider: a 4000-pixel upload becomes a correctly cropped 400-pixel
card, a 256-pixel avatar, and a 32-pixel blurhash without three separate uploads.

**Store image bytes in Postgres as `bytea`.** Rejected firmly. Every `select *` on `property_media` would load
megabytes, backups grow by a factor unrelated to the data's importance, and serving an image would consume an
API instance.

**An S3 bucket plus CloudFront or Imgix.** Rejected. Roughly the same capability at four times the configuration.

**Upload through the API.** Rejected. An 8 MB video upload through an Express instance consumes memory and a
connection slot on the same process serving the listing page.

**Two providers, one for images and something else for documents.** Rejected. One integration for everything.

## Consequences

**Easier.** Image optimisation is one URL change rather than a re-upload. Signed URLs mean the API does not
proxy bytes, so a 2 MB download costs nothing on the API. One provider for everything. Transformations are
named and referenced, so they cannot be built from user input.

**Harder.** An external dependency for every image, with a per-delivery bandwidth cost. Upload tickets add a
signature step that must be right or uploads fail. Private-document access is only as good as the expiry and
the audit write. `resource_type: 'raw'` for documents means the image transformation names do not apply, so
document previews need their own path.

**Cost.** ImageKit Forever Free: 20 GB bandwidth, 3 GB DAM storage, 500 video units. Estimated assets ~10 GB and
estimated bandwidth ~16 GB/month at launch; headroom is roughly 1.5x.

## Revisit when

- Bandwidth consistently exceeds 80% of the plan. Check: ImageKit's usage dashboard.
- Cost per GB becomes materially cheaper elsewhere at launch volume. Check: a total-cost comparison with S3
  plus an image processor.
- Upload failure rate from the provider exceeds 1%. Check: the upload error rate in the observability dashboard.

Moving to S3 at that point is a change of URL signing and a static transform strategy, not a data migration,
because metadata is already in Postgres.

## Related

- [`../14-media-and-storage.md`](../14-media-and-storage.md)
- [`../12-documents-and-pdfs.md § Storage`](../12-documents-and-pdfs.md#2-storage)
- [`../19-security.md § Transport`](../19-security.md#11-transport-and-headers)
