import { useEffect, useRef } from 'react';
import { usePerformanceTier } from '../hooks/usePerformanceTier';

interface Particle {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  alpha: number;
  hue: string;
}

const SPICE_COLORS = [
  '249, 87, 31', // saffron coral
  '217, 130, 11', // turmeric gold
  '30, 123, 78', // cardamom green
];

/**
 * Lightweight 60fps Canvas2D ambient spice-dust backdrop.
 * Automatically throttles particle count on balanced devices and disables on reduced-motion.
 */
export function AmbientBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tier = usePerformanceTier();

  useEffect(() => {
    if (tier === 'reduced') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, tier === 'high' ? 1.5 : 1);
    const count = tier === 'high' ? 28 : 12;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    };
    resize();

    const particles: Particle[] = Array.from({ length: count }, (_, idx) => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: (1.6 + Math.random() * 2.8) * dpr,
      vx: (Math.random() - 0.5) * 0.28 * dpr,
      vy: -(0.12 + Math.random() * 0.3) * dpr,
      alpha: 0.14 + Math.random() * 0.24,
      hue: SPICE_COLORS[idx % SPICE_COLORS.length]!,
    }));

    const render = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        if (p.y < -10) {
          p.y = canvas.height + 10;
          p.x = Math.random() * canvas.width;
        }
        if (p.x < -10) p.x = canvas.width + 10;
        if (p.x > canvas.width + 10) p.x = -10;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${p.hue}, ${p.alpha})`;
        ctx.fill();
      }
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    window.addEventListener('resize', resize, { passive: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [tier]);

  if (tier === 'reduced') return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
