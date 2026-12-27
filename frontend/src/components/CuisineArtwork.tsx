import { useState } from 'react';
import { motion } from 'motion/react';
import { usePerformanceTier } from '../hooks/usePerformanceTier';
import { getCuisineImageUrl, getCuisineTheme } from '../lib/cuisine-visuals';

interface CuisineArtworkProps {
  cuisine: string;
  compact?: boolean;
  ambientMotion?: boolean;
  eager?: boolean;
  className?: string;
}

function DishCenterpiece({
  cuisine,
  accent,
  garnish,
}: {
  cuisine: string;
  accent: string;
  garnish: string;
}) {
  switch (cuisine) {
    case 'Street Food':
      return (
        <g>
          <circle cx="222" cy="88" r="35" fill="#FDE7B7" />
          <circle cx="208" cy="82" r="10" fill="#E3973B" />
          <circle cx="233" cy="80" r="10" fill="#E3973B" />
          <circle cx="220" cy="98" r="10" fill="#E3973B" />
          <circle cx="208" cy="82" r="5" fill="#FFFDF9" />
          <circle cx="233" cy="80" r="5" fill="#1E7B4E" />
          <circle cx="220" cy="98" r="5" fill="#8E2D1A" />
          <circle cx="215" cy="76" r="2.2" fill="#C83232" />
          <circle cx="229" cy="93" r="2.2" fill="#C83232" />
        </g>
      );
    case 'Seafood':
      return (
        <g>
          <circle cx="222" cy="88" r="35" fill="#FBE5D6" />
          <path d="M202 88 C208 72, 238 72, 242 90 C236 102, 210 102, 202 88 Z" fill="#DC4E2C" />
          <circle cx="212" cy="98" r="6" fill="#FCE26B" />
          <circle cx="236" cy="77" r="4" fill={garnish} />
        </g>
      );
    default:
      return (
        <g>
          <circle cx="222" cy="88" r="34" fill={accent} fillOpacity="0.9" />
          <ellipse cx="218" cy="83" rx="18" ry="12" fill="#FFF4E6" fillOpacity="0.4" />
          <circle cx="233" cy="79" r="5" fill={garnish} />
          <circle cx="209" cy="95" r="4.5" fill="#FDE0A6" />
        </g>
      );
  }
}

export function CuisineArtwork({
  cuisine,
  compact = false,
  ambientMotion = false,
  eager = false,
  className = '',
}: CuisineArtworkProps) {
  const theme = getCuisineTheme(cuisine);
  const imageUrl = getCuisineImageUrl(cuisine);
  const [imgFailed, setImgFailed] = useState(false);
  const tier = usePerformanceTier();
  const safeId = cuisine.replace(/\s+/g, '-');

  return (
    <div
      className={`relative overflow-hidden bg-gradient-to-br ${theme.gradient} ${
        compact ? 'h-24 w-full' : 'h-44 w-full'
      } ${className}`}
      aria-hidden="true"
    >
      <motion.div
        className="h-full w-full"
        animate={
          ambientMotion && tier !== 'reduced'
            ? {
                y: [-2.5, 2.5, -2.5],
                x: [-1.5, 1.5, -1.5],
                rotate: [-1.2, 1.2, -1.2],
              }
            : undefined
        }
        transition={
          ambientMotion && tier !== 'reduced'
            ? { duration: 4.8, repeat: Infinity, ease: 'easeInOut' }
            : undefined
        }
      >
        {imageUrl && !imgFailed ? (
          <img
            src={imageUrl}
            alt=""
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover object-center"
          />
        ) : (
          <svg viewBox="0 0 320 160" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
            <defs>
              <radialGradient id={`glow-${safeId}`} cx="50%" cy="50%" r="55%">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.52" />
                <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
              </radialGradient>
              <radialGradient id={`shadow-${safeId}`} cx="50%" cy="55%" r="50%">
                <stop offset="65%" stopColor="#1E1B18" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#1E1B18" stopOpacity="0" />
              </radialGradient>
            </defs>

            <circle cx="242" cy="42" r="90" fill={`url(#glow-${safeId})`} />
            <circle cx="52" cy="135" r="56" fill="#FFFFFF" fillOpacity="0.18" />
            <ellipse cx="222" cy="96" rx="64" ry="52" fill={`url(#shadow-${safeId})`} />

            <circle
              cx="222"
              cy="86"
              r="56"
              fill={theme.plateColor}
              stroke="#1E1B18"
              strokeOpacity="0.12"
              strokeWidth="2"
            />
            <circle
              cx="222"
              cy="86"
              r="46"
              fill="none"
              stroke={theme.accent}
              strokeOpacity="0.22"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />

            <DishCenterpiece cuisine={cuisine} accent={theme.accent} garnish={theme.garnishColor} />

            <circle
              cx="144"
              cy="112"
              r="21"
              fill={theme.plateColor}
              stroke="#1E1B18"
              strokeOpacity="0.12"
              strokeWidth="1.5"
            />
            <circle cx="144" cy="112" r="14" fill={theme.garnishColor} fillOpacity="0.88" />
          </svg>
        )}
      </motion.div>
    </div>
  );
}
