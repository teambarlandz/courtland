// integrations/imagekit/images.ts — asset ownership checks. A public_id is
// only acceptable when it lives under the property's folder, which is exactly
// the folder the upload ticket signed (docs/14 §6).
export function publicIdBelongsToProperty(publicId: string, propertyId: string): boolean {
  const prefix = `courtland/properties/${propertyId}/`;
  return publicId.startsWith(prefix) && publicId.length > 0;
}
