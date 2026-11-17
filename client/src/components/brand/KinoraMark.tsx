import { useId } from "react";

/** The K that stands on the lit safelight square. Same geometry as brand/kinora-mark.svg. */
export const K_PATH = "M34 25H46.5V75H34Z M45 54.5 L61.5 25 H75.5 L52.5 61 Z M51.5 48 L77 75 H62.5 L45.5 58.5 Z";

/** The safelight square and its K, with no background tile, for use on dark surfaces. */
export function KinoraMark({ size = 96, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="Kinora">
      <defs>
        <radialGradient id={`${id}g`} cx="42%" cy="36%" r="74%">
          <stop offset="0" stopColor="#FFD7A0" /><stop offset=".38" stopColor="#FFA048" /><stop offset=".78" stopColor="#E8661F" /><stop offset="1" stopColor="#A8381A" />
        </radialGradient>
      </defs>
      <rect width="100" height="100" rx="24" fill={`url(#${id}g)`} />
      <path transform="translate(50 50) scale(.84) translate(-55.5 -50)" d={K_PATH} fill="#2B1206" />
    </svg>
  );
}
