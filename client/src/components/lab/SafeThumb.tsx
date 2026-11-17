import { useState } from "react";
import { ImageOff } from "lucide-react";

/**
 * A gallery thumbnail that admits when its photo is gone. Browsers can lose
 * the files behind stored photos (cleared site data, storage pressure); then
 * the tile says so instead of showing a broken-image icon.
 */
export function SafeThumb({ src, className, loading }: { src: string | undefined; className?: string; loading?: "lazy" | "eager" }) {
  const [missing, setMissing] = useState(false);
  if (!src || missing) {
    return (
      <span className={`k-missing ${className ?? ""}`} role="img" aria-label="Photo missing: import it again">
        <ImageOff aria-hidden="true" />
        <small>Missing · import again</small>
      </span>
    );
  }
  return <img src={src} alt="" className={className} loading={loading} decoding="async" draggable={false} onError={() => setMissing(true)} />;
}
