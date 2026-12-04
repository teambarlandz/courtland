// packages/ui/src/property/Gallery.tsx — property images; every image has alt.
interface GalleryImage {
  src: string;
  alt: string;
}

export function Gallery({ images }: { images: readonly GalleryImage[] }) {
  if (images.length === 0) return null;
  return (
    <ul className="gallery">
      {images.map((image) => (
        <li key={image.src}>
          <img src={image.src} alt={image.alt} loading="lazy" decoding="async" />
        </li>
      ))}
    </ul>
  );
}
