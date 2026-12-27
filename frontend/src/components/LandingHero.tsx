import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  ArrowRight,
  Flame,
  Lock,
  ShieldCheck,
  Sparkles,
  Star,
  UtensilsCrossed,
} from 'lucide-react';
import { motion } from 'motion/react';
import { usePerformanceTier } from '../hooks/usePerformanceTier';
import { AmbientBackdrop } from './AmbientBackdrop';
import { GenieMascot } from './GenieMascot';

gsap.registerPlugin(ScrollTrigger);

interface LandingHeroProps {
  isAuthenticated: boolean;
  onExploreKitchens: () => void;
  onOpenGenie: () => void;
  onOpenAuth: (tab: 'login' | 'register') => void;
  onSelectCuisine?: (cuisine: string) => void;
}

const BACKGROUND_PLATES = [
  {
    cuisine: 'Chinese',
    image: '/images/chinese.jpg',
    alt: 'Indo-Chinese Hakka noodles',
    className: '-top-8 -left-10 h-36 w-36 opacity-55 blur-[1px] sm:h-44 sm:w-44',
    path: [
      { x: 14, y: -18, rotation: 8 },
      { x: -10, y: 12, rotation: -6 },
    ],
    duration: 7.4,
  },
  {
    cuisine: 'Healthy',
    image: '/images/healthy.jpg',
    alt: 'Harvest grain bowl',
    className: '-bottom-10 -right-8 h-40 w-40 opacity-55 blur-[1px] sm:h-48 sm:w-48',
    path: [
      { x: -16, y: 16, rotation: -9 },
      { x: 12, y: -14, rotation: 7 },
    ],
    duration: 8.6,
  },
];

const FOREGROUND_DISHES = [
  {
    cuisine: 'South Indian',
    image: '/images/south-indian.jpg',
    label: 'Mysore Dosa',
    meta: '4.8 ★ · Bengaluru',
    positionClass: '-top-6 -left-3 sm:-left-8',
    waypoints: [
      { x: 10, y: -16, rotation: -4 },
      { x: -8, y: -6, rotation: 3 },
      { x: 6, y: 10, rotation: -2 },
    ],
    duration: 4.4,
  },
  {
    cuisine: 'North Indian',
    image: '/images/north-indian.jpg',
    label: 'Paneer Makhani',
    meta: '25 min · Delhi',
    positionClass: 'top-8 -right-3 sm:-right-8',
    waypoints: [
      { x: -12, y: 14, rotation: 5 },
      { x: 8, y: -12, rotation: -3 },
      { x: -6, y: -4, rotation: 4 },
    ],
    duration: 5.2,
  },
  {
    cuisine: 'Desserts',
    image: '/images/desserts.jpg',
    label: 'Saffron Rasmalai',
    meta: 'Jain-friendly',
    positionClass: '-bottom-5 left-2 sm:left-4',
    waypoints: [
      { x: 14, y: 10, rotation: 4 },
      { x: -10, y: -14, rotation: -5 },
      { x: 4, y: -6, rotation: 2 },
    ],
    duration: 4.8,
  },
];

export function LandingHero({
  isAuthenticated,
  onExploreKitchens,
  onOpenGenie,
  onOpenAuth,
  onSelectCuisine,
}: LandingHeroProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const bgLayerRef = useRef<HTMLDivElement | null>(null);
  const midLayerRef = useRef<HTMLDivElement | null>(null);
  const fgLayerRef = useRef<HTMLDivElement | null>(null);

  const bgPlateRefs = useRef<Array<HTMLDivElement | null>>([]);
  const centerPlateRef = useRef<HTMLButtonElement | null>(null);
  const centerImgRef = useRef<HTMLImageElement | null>(null);
  const fgPlateRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const tier = usePerformanceTier();

  useEffect(() => {
    const section = sectionRef.current;
    if (!section || tier === 'reduced') return;

    const ctx = gsap.context(() => {
      // 1. Smooth staggered entrance of food elements
      gsap.from([centerPlateRef.current, ...fgPlateRefs.current.filter(Boolean)], {
        opacity: 0,
        y: 28,
        scale: 0.9,
        duration: 0.85,
        stagger: 0.12,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });

      // 2. Background depth plates: slow counter-drifting organic paths + rotation
      bgPlateRefs.current.forEach((el, idx) => {
        const spec = BACKGROUND_PLATES[idx];
        if (!el || !spec) return;
        const tl = gsap.timeline({ repeat: -1, yoyo: true });
        spec.path.forEach((step) => {
          tl.to(el, {
            x: step.x,
            y: step.y,
            rotation: step.rotation,
            duration: spec.duration / spec.path.length,
            ease: 'sine.inOut',
          });
        });
      });

      // 3. Centerpiece Biryani plate: continuous orbital drift + gentle slow rotation
      if (centerPlateRef.current) {
        const centerTl = gsap.timeline({ repeat: -1, yoyo: true });
        centerTl
          .to(centerPlateRef.current, {
            x: 8,
            y: -14,
            duration: 3.2,
            ease: 'sine.inOut',
          })
          .to(centerPlateRef.current, {
            x: -8,
            y: -6,
            duration: 3.0,
            ease: 'sine.inOut',
          });
      }
      if (centerImgRef.current) {
        gsap.to(centerImgRef.current, {
          rotation: 360,
          duration: 48,
          repeat: -1,
          ease: 'none',
        });
      }

      // 4. Foreground orbiting food plates: independent multi-waypoint paths + rotation
      fgPlateRefs.current.forEach((el, idx) => {
        const spec = FOREGROUND_DISHES[idx];
        if (!el || !spec) return;
        const tl = gsap.timeline({ repeat: -1, yoyo: true });
        spec.waypoints.forEach((pt) => {
          tl.to(el, {
            x: pt.x,
            y: pt.y,
            rotation: pt.rotation,
            duration: spec.duration / spec.waypoints.length,
            ease: 'sine.inOut',
          });
        });
      });

      // 5. Scroll-based depth movement across layers
      if (bgLayerRef.current) {
        gsap.to(bgLayerRef.current, {
          y: 56,
          x: -18,
          ease: 'none',
          scrollTrigger: {
            trigger: section,
            start: 'top top',
            end: 'bottom top',
            scrub: 0.8,
          },
        });
      }
      if (midLayerRef.current) {
        gsap.to(midLayerRef.current, {
          y: -38,
          rotation: 4,
          ease: 'none',
          scrollTrigger: {
            trigger: section,
            start: 'top top',
            end: 'bottom top',
            scrub: 0.6,
          },
        });
      }
      if (fgLayerRef.current) {
        gsap.to(fgLayerRef.current, {
          y: -68,
          x: 16,
          ease: 'none',
          scrollTrigger: {
            trigger: section,
            start: 'top top',
            end: 'bottom top',
            scrub: 0.5,
          },
        });
      }
    }, section);

    // 6. Mouse-responsive parallax across depth layers (high/balanced tiers)
    const bgX = bgLayerRef.current
      ? gsap.quickTo(bgLayerRef.current, 'x', { duration: 0.6, ease: 'power2.out' })
      : null;
    const bgY = bgLayerRef.current
      ? gsap.quickTo(bgLayerRef.current, 'y', { duration: 0.6, ease: 'power2.out' })
      : null;
    const midX = midLayerRef.current
      ? gsap.quickTo(midLayerRef.current, 'x', { duration: 0.5, ease: 'power2.out' })
      : null;
    const midY = midLayerRef.current
      ? gsap.quickTo(midLayerRef.current, 'y', { duration: 0.5, ease: 'power2.out' })
      : null;
    const fgX = fgLayerRef.current
      ? gsap.quickTo(fgLayerRef.current, 'x', { duration: 0.4, ease: 'power2.out' })
      : null;
    const fgY = fgLayerRef.current
      ? gsap.quickTo(fgLayerRef.current, 'y', { duration: 0.4, ease: 'power2.out' })
      : null;

    const handleMouseMove = (e: MouseEvent) => {
      const rect = section.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      const ny = (e.clientY - rect.top) / rect.height - 0.5;
      bgX?.(nx * -22);
      bgY?.(ny * -16);
      midX?.(nx * 16);
      midY?.(ny * 12);
      fgX?.(nx * 32);
      fgY?.(ny * 24);
    };

    section.addEventListener('mousemove', handleMouseMove, { passive: true });
    return () => {
      section.removeEventListener('mousemove', handleMouseMove);
      ctx.revert();
    };
  }, [tier]);

  return (
    <section
      ref={sectionRef}
      className="editorial-grid-bg relative overflow-hidden border-b border-[#E4DBCD] py-12 sm:py-20"
    >
      <AmbientBackdrop />

      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-20 -right-20 h-80 w-80 rounded-full bg-[#F9571F]/14 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -left-20 h-80 w-80 rounded-full bg-[#D9820B]/12 blur-3xl"
      />

      <div className="relative z-10 mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
        {/* Left Editorial Column */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="lg:col-span-6"
        >
          <div className="inline-flex items-center gap-2 rounded-full border border-[#E4DBCD] bg-[#FFFDF9]/95 px-3.5 py-1.5 text-xs font-semibold text-[#5E574E] shadow-xs">
            <Sparkles className="h-3.5 w-3.5 text-[#F9571F]" />
            <span>MCP-Powered Culinary Concierge · 6 Indian Cities · 120 Kitchens</span>
          </div>

          <h1 className="font-display mt-5 text-4xl leading-[1.03] font-semibold tracking-tight text-[#1E1B18] sm:text-5xl lg:text-[3.5rem]">
            Curated local kitchens,{' '}
            <span className="relative inline-block italic text-[#F9571F]">
              verified
              <motion.span
                aria-hidden="true"
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 0.55, delay: 0.25 }}
                className="absolute -bottom-1 left-0 h-1.5 w-full origin-left rounded-full bg-[#F9571F]/30"
              />
            </span>{' '}
            before every bite.
          </h1>

          <p className="mt-4 max-w-xl text-base leading-relaxed text-[#5E574E] sm:text-lg">
            Meet <strong className="font-semibold text-[#1E1B18]">Twiggy Genie</strong> — your
            real-time food concierge backed by PostgreSQL transactions, strict allergen &amp; Jain
            validation, prompt-injection sanitization, and live MCP tool traces.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              onClick={onExploreKitchens}
              className="inline-flex items-center gap-2 rounded-full bg-[#1E1B18] px-6 py-3.5 text-sm font-semibold text-[#FAF6F0] shadow-lg shadow-[#1E1B18]/15 transition hover:bg-[#332E29]"
            >
              <UtensilsCrossed className="h-4 w-4 text-[#F9571F]" />
              Explore 120 Kitchens
            </motion.button>

            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              onClick={onOpenGenie}
              className="inline-flex items-center gap-2 rounded-full bg-[#F9571F] px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-[#F9571F]/30 transition hover:bg-[#DC420E]"
            >
              Ask Genie AI
              <ArrowRight className="h-4 w-4" />
            </motion.button>

            {!isAuthenticated && (
              <motion.button
                type="button"
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => onOpenAuth('register')}
                className="inline-flex items-center gap-2 rounded-full border border-[#E4DBCD] bg-[#FFFDF9] px-5 py-3.5 text-sm font-semibold text-[#1E1B18] shadow-2xs transition hover:border-[#1E1B18]/40"
              >
                Create Diet Profile
              </motion.button>
            )}
          </div>

          <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-[#E4DBCD] bg-[#FFFDF9]/95 p-3.5 shadow-2xs">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1E7B4E]">
                <ShieldCheck className="h-4 w-4" />
                Deterministic Safety
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#5E574E]">
                Enforces veg, Jain, eggetarian, and 7 allergens in backend transactions.
              </p>
            </div>
            <div className="rounded-2xl border border-[#E4DBCD] bg-[#FFFDF9]/95 p-3.5 shadow-2xs">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#F9571F]">
                <Lock className="h-4 w-4" />
                Two-Step Confirmation
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#5E574E]">
                Server-quoted totals, expiring confirmation IDs &amp; extra ₹2,000 gate.
              </p>
            </div>
            <div className="rounded-2xl border border-[#E4DBCD] bg-[#FFFDF9]/95 p-3.5 shadow-2xs">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#D9820B]">
                <Sparkles className="h-4 w-4" />
                Visible MCP Traces
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#5E574E]">
                Every Gemini tool call, policy block, and injection strip is inspectable.
              </p>
            </div>
          </div>
        </motion.div>

        {/* Right Layered 3D-Depth Culinary Stage */}
        <div className="relative mx-auto w-full max-w-lg lg:col-span-6">
          <div className="relative flex flex-col items-center">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#E4DBCD] bg-[#1E1B18] px-3.5 py-1.5 text-[11px] font-semibold text-[#FAF6F0] shadow-lg">
              <Flame className="h-3.5 w-3.5 text-[#F9571F]" />
              Spice 0–5 · Live Allergen Guard · SSE Streaming
            </div>

            <div className="relative flex h-80 w-80 items-center justify-center sm:h-96 sm:w-96">
              {/* Background Depth Layer */}
              <div ref={bgLayerRef} className="pointer-events-none absolute inset-0 z-0">
                {BACKGROUND_PLATES.map((bg, idx) => (
                  <div
                    key={bg.cuisine}
                    ref={(el) => {
                      bgPlateRefs.current[idx] = el;
                    }}
                    className={`absolute overflow-hidden rounded-full border-2 border-[#FFFDF9]/70 shadow-lg ${bg.className}`}
                  >
                    <img
                      src={bg.image}
                      alt={bg.alt}
                      loading="eager"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  </div>
                ))}
              </div>

              {/* Midground Studio Ring + Rotating Centerpiece */}
              <div
                ref={midLayerRef}
                className="relative z-10 flex h-64 w-64 items-center justify-center rounded-full border border-dashed border-[#F9571F]/40 bg-gradient-to-br from-[#FFF4E6]/90 via-[#FAF6F0]/80 to-[#F5DEC2]/90 shadow-2xl sm:h-76 sm:w-76"
              >
                <button
                  ref={centerPlateRef}
                  type="button"
                  onClick={() => {
                    onSelectCuisine?.('Biryani');
                    onExploreKitchens();
                  }}
                  aria-label="Explore Biryani kitchens"
                  className="group relative h-52 w-52 overflow-hidden rounded-full border-4 border-[#FFFDF9] shadow-2xl sm:h-64 sm:w-64"
                >
                  <img
                    ref={centerImgRef}
                    src="/images/biryani.jpg"
                    alt="Hyderabad Saffron Dum Biryani"
                    loading="eager"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#1E1B18]/85 via-[#1E1B18]/40 to-transparent p-3 text-center text-white">
                    <p className="text-[10px] font-semibold uppercase tracking-widest text-[#FDE0A6]">
                      Signature Handi
                    </p>
                    <p className="font-display text-sm font-semibold">Saffron Dum Biryani</p>
                  </div>
                </button>
              </div>

              {/* Foreground Orbiting Plates */}
              <div ref={fgLayerRef} className="pointer-events-none absolute inset-0 z-20">
                {FOREGROUND_DISHES.map((dish, idx) => (
                  <button
                    key={dish.cuisine}
                    ref={(el) => {
                      fgPlateRefs.current[idx] = el;
                    }}
                    type="button"
                    onClick={() => {
                      onSelectCuisine?.(dish.cuisine);
                      onExploreKitchens();
                    }}
                    className={`pointer-events-auto absolute flex items-center gap-2.5 rounded-2xl border border-[#E4DBCD] bg-[#FFFDF9]/95 p-1.5 pr-3.5 shadow-xl backdrop-blur-sm transition-colors hover:border-[#F9571F] ${dish.positionClass}`}
                  >
                    <img
                      src={dish.image}
                      alt={dish.label}
                      loading="eager"
                      decoding="async"
                      className="h-12 w-12 rounded-full border border-[#E4DBCD] object-cover shadow-xs sm:h-14 sm:w-14"
                    />
                    <div className="text-left">
                      <p className="font-display text-xs font-semibold text-[#1E1B18]">
                        {dish.label}
                      </p>
                      <p className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#5E574E]">
                        <Star className="h-2.5 w-2.5 fill-[#F9571F] text-[#F9571F]" />
                        {dish.meta}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Live Genie Curation Strip */}
            <div className="mt-8 flex w-full items-center justify-between gap-3 rounded-3xl border border-[#E4DBCD] bg-[#FFFDF9]/95 px-4 py-3 shadow-md backdrop-blur-sm">
              <div className="flex items-center gap-3">
                <GenieMascot mood="idle" size={44} />
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#F9571F]">
                    Live Kitchen Curation
                  </p>
                  <p className="font-display text-base font-semibold text-[#1E1B18]">
                    3,000 Verified Dishes
                  </p>
                </div>
              </div>
              <span className="rounded-full bg-[#E8F5EE] px-3 py-1 font-mono text-[11px] font-semibold text-[#1E7B4E]">
                SSE · MCP
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
