import { motion } from 'motion/react';

export type GenieMood = 'idle' | 'thinking' | 'tool' | 'guard' | 'celebrate';

const MOOD_COPY: Readonly<Record<GenieMood, { label: string; glow: string }>> = {
  idle: { label: 'Ready to curate', glow: 'rgba(249, 87, 31, 0.20)' },
  thinking: { label: 'Streaming thoughts', glow: 'rgba(217, 130, 11, 0.30)' },
  tool: { label: 'Calling MCP tools', glow: 'rgba(30, 123, 78, 0.28)' },
  guard: { label: 'Safety guard active', glow: 'rgba(200, 50, 50, 0.28)' },
  celebrate: { label: 'Order ready', glow: 'rgba(249, 87, 31, 0.35)' },
};

export function GenieMascot({ mood = 'idle', size = 56 }: { mood?: GenieMood; size?: number }) {
  const meta = MOOD_COPY[mood];
  const isAnimated = mood === 'thinking' || mood === 'tool';

  return (
    <motion.div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      animate={
        isAnimated
          ? { y: [0, -3, 0], scale: [1, 1.03, 1] }
          : mood === 'celebrate'
            ? { rotate: [0, -4, 4, 0] }
            : { y: 0 }
      }
      transition={{
        duration: isAnimated ? 1.4 : 0.6,
        repeat: isAnimated ? Infinity : 0,
        ease: 'easeInOut',
      }}
      aria-label={`Twiggy Genie mascot: ${meta.label}`}
    >
      <div
        className="absolute inset-0 rounded-full blur-md transition-colors duration-300"
        style={{ backgroundColor: meta.glow }}
      />
      <svg viewBox="0 0 80 80" width={size} height={size} className="relative z-10">
        {/* Warm spice halo */}
        <circle cx="40" cy="40" r="37" fill="#FFF7EE" stroke="#E4DBCD" strokeWidth="1.5" />

        {/* Brass culinary lamp base */}
        <path
          d="M23 55 C23 61, 57 61, 57 55 L52 47 L28 47 Z"
          fill="#D9820B"
          stroke="#1E1B18"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M53 50 C62 47, 65 52, 57 56"
          fill="none"
          stroke="#1E1B18"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <ellipse
          cx="40"
          cy="47"
          rx="13"
          ry="3.5"
          fill="#F9C15C"
          stroke="#1E1B18"
          strokeWidth="1.6"
        />

        {/* Genie head / saffron cloud spirit */}
        <path
          d="M26 42 C24 30, 31 20, 40 20 C49 20, 56 30, 54 42 C50 45, 30 45, 26 42 Z"
          fill={mood === 'guard' ? '#C83232' : '#F9571F'}
          stroke="#1E1B18"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />

        {/* Chef turban / crown curl */}
        <path
          d="M32 22 C33 13, 47 13, 48 22"
          fill="#FFFDF9"
          stroke="#1E1B18"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <circle cx="40" cy="17" r="2.6" fill="#D9820B" stroke="#1E1B18" strokeWidth="1.2" />

        {/* Expressive eyes */}
        {mood === 'guard' ? (
          <>
            <path d="M32 31 L36 33" stroke="#FFFDF9" strokeWidth="2" strokeLinecap="round" />
            <path d="M48 31 L44 33" stroke="#FFFDF9" strokeWidth="2" strokeLinecap="round" />
            <circle cx="34.5" cy="34.5" r="1.7" fill="#FFFDF9" />
            <circle cx="45.5" cy="34.5" r="1.7" fill="#FFFDF9" />
          </>
        ) : (
          <>
            <circle cx="34.5" cy="33.5" r="2" fill="#FFFDF9" />
            <circle cx="45.5" cy="33.5" r="2" fill="#FFFDF9" />
          </>
        )}

        {/* Smile */}
        <path
          d={mood === 'guard' ? 'M35 40 Q40 37 45 40' : 'M35 38 Q40 42 45 38'}
          fill="none"
          stroke="#FFFDF9"
          strokeWidth="1.9"
          strokeLinecap="round"
        />

        {/* Sparkle star */}
        <path
          d="M62 20 L63.6 24.4 L68 26 L63.6 27.6 L62 32 L60.4 27.6 L56 26 L60.4 24.4 Z"
          fill="#F9571F"
        />
      </svg>
    </motion.div>
  );
}
