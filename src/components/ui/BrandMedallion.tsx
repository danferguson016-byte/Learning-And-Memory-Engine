import React from "react";

interface BrandMedallionProps {
  compact?: boolean;
}

/**
 * Custom SVG medallion: parallel concentric ring borders around a deep forest-green circle
 * containing an upward-branching granite tree and grounded root system.
 */
export const BrandMedallion: React.FC<BrandMedallionProps> = ({ compact = false }) => {
  const size = compact ? 40 : 52;

  return (
    <div className="flex items-center gap-3.5 min-w-0">
      <svg
        width={size}
        height={size}
        viewBox="0 0 80 80"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        {/* Outer parallel concentric ring borders */}
        <circle cx="40" cy="40" r="38" stroke="#1B3B2F" strokeWidth="1.6" className="dark:stroke-[#5BA386]" />
        <circle cx="40" cy="40" r="34.2" stroke="#9C6324" strokeWidth="0.9" className="dark:stroke-[#D69B4F]" />
        <circle cx="40" cy="40" r="31.5" fill="#1B3B2F" className="dark:fill-[#162C24]" />
        <circle cx="40" cy="40" r="29.5" stroke="#EAE3D2" strokeOpacity="0.28" strokeWidth="0.7" />

        {/* Ground horizon arc */}
        <path
          d="M 18 52.5 Q 40 49.5 62 52.5"
          stroke="#C7C2B6"
          strokeOpacity="0.45"
          strokeWidth="0.9"
          strokeLinecap="round"
        />

        {/* Roots (granite stone tones descending cleanly) */}
        <path
          d="M 40 50.5 C 39.2 54.5 35.5 58 29 61.5"
          stroke="#CFCAC0"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <path
          d="M 40 50.5 C 40.8 54.5 44.5 58 51 61.5"
          stroke="#CFCAC0"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <path
          d="M 40 51.5 C 39.5 56 38 60.5 35 64.5"
          stroke="#B5B0A4"
          strokeWidth="1.15"
          strokeLinecap="round"
        />
        <path
          d="M 40 51.5 C 40.5 56 42 60.5 45 64.5"
          stroke="#B5B0A4"
          strokeWidth="1.15"
          strokeLinecap="round"
        />
        <path
          d="M 40 52 L 40 65.5"
          stroke="#9E9A90"
          strokeWidth="1.0"
          strokeLinecap="round"
        />
        <path
          d="M 35.5 57 C 33 58.5 31 61 28 62.5"
          stroke="#A8A398"
          strokeWidth="0.95"
          strokeLinecap="round"
        />
        <path
          d="M 44.5 57 C 47 58.5 49 61 52 62.5"
          stroke="#A8A398"
          strokeWidth="0.95"
          strokeLinecap="round"
        />

        {/* Granite trunk tapering upward */}
        <path
          d="M 37.6 51.5 C 38.4 45 38.8 39 39.2 31.5 L 40.8 31.5 C 41.2 39 41.6 45 42.4 51.5 Z"
          fill="#D8D4CA"
        />

        {/* Primary upward-branching granite limbs */}
        <path
          d="M 40 37 C 36.5 33.5 31 31.5 24.5 29"
          stroke="#D8D4CA"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path
          d="M 40 37 C 43.5 33.5 49 31.5 55.5 29"
          stroke="#D8D4CA"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path
          d="M 40 33 C 36.8 27.5 33 23.5 28 19.5"
          stroke="#DDD9CF"
          strokeWidth="1.65"
          strokeLinecap="round"
        />
        <path
          d="M 40 33 C 43.2 27.5 47 23.5 52 19.5"
          stroke="#DDD9CF"
          strokeWidth="1.65"
          strokeLinecap="round"
        />
        <path
          d="M 40 32 L 40 16.5"
          stroke="#E4E0D6"
          strokeWidth="1.5"
          strokeLinecap="round"
        />

        {/* Secondary fine canopy branches */}
        <path
          d="M 32.5 32.5 C 29.5 29.5 26 27 21.5 26"
          stroke="#C7C2B6"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
        <path
          d="M 47.5 32.5 C 50.5 29.5 54 27 58.5 26"
          stroke="#C7C2B6"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
        <path
          d="M 35 26 C 32 23 28.5 22 25 22.5"
          stroke="#C7C2B6"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
        <path
          d="M 45 26 C 48 23 51.5 22 55 22.5"
          stroke="#C7C2B6"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
        <path
          d="M 40 24 C 37.5 20.5 35.5 18 33.5 15.5"
          stroke="#D8D4CA"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
        <path
          d="M 40 24 C 42.5 20.5 44.5 18 46.5 15.5"
          stroke="#D8D4CA"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
      </svg>

      <div className="min-w-0">
        <div className="font-editorial text-xl sm:text-2xl font-semibold tracking-tight text-[var(--sm-ink)] leading-tight whitespace-nowrap">
          Signature Minds
        </div>
        <div className="text-xs text-[var(--sm-ink-secondary)] leading-snug truncate">
          Daniel M. Ferguson, PhD • Functional Cognitive &amp; Memory Architecture
        </div>
      </div>
    </div>
  );
};
