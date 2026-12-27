import { useEffect, useState } from 'react';

export type PerformanceTier = 'high' | 'balanced' | 'reduced';

export function usePerformanceTier(): PerformanceTier {
  const [tier, setTier] = useState<PerformanceTier>(() => {
    if (typeof window === 'undefined') return 'balanced';
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return 'reduced';

    const cores = navigator.hardwareConcurrency ?? 4;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
    if (cores <= 2 || memory <= 2) return 'balanced';
    return 'high';
  });

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;

    const handleChange = () => {
      if (mq.matches) {
        setTier('reduced');
      } else {
        const cores = navigator.hardwareConcurrency ?? 4;
        const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
        setTier(cores <= 2 || memory <= 2 ? 'balanced' : 'high');
      }
    };

    mq.addEventListener?.('change', handleChange);
    return () => mq.removeEventListener?.('change', handleChange);
  }, []);

  return tier;
}
