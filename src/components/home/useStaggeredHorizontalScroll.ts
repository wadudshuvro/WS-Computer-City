'use client';

import { useEffect, useRef, type RefObject } from 'react';

type Options = {
  /** 0 = Top Deals, 1 = first showcase row, etc. Offsets when this row auto-scrolls. */
  sequenceIndex: number;
  /** Ms between each auto step for every row (same rhythm, different phase). */
  stepIntervalMs?: number;
  /** Extra delay per sequence index so rows do not move together. */
  staggerMs?: number;
  /** Fraction of visible width to scroll each step. */
  stepRatio?: number;
  enabled?: boolean;
};

/**
 * Gently auto-scrolls a horizontal product strip. Rows use sequenceIndex so
 * Top Deals moves first, then the next carousel, and so on — not all at once.
 */
export function useStaggeredHorizontalScroll(
  scrollerRef: RefObject<HTMLDivElement | null>,
  { sequenceIndex, stepIntervalMs = 4800, staggerMs = 1400, stepRatio = 0.72, enabled = true }: Options
) {
  const pausedRef = useRef(false);
  const draggingRef = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    const node = scrollerRef.current;
    if (!node) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const onEnter = () => {
      pausedRef.current = true;
    };
    const onLeave = () => {
      pausedRef.current = false;
    };
    node.addEventListener('pointerenter', onEnter);
    node.addEventListener('pointerleave', onLeave);
    node.addEventListener('focusin', onEnter);
    node.addEventListener('focusout', onLeave);

    const tick = () => {
      if (pausedRef.current || draggingRef.current || document.hidden) return;
      const el = scrollerRef.current;
      if (!el) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 8) return;

      const step = Math.max(220, el.clientWidth * stepRatio);
      const atEnd = el.scrollLeft >= max - 8;

      if (atEnd) {
        el.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        el.scrollBy({ left: step, behavior: 'smooth' });
      }
    };

    const phase = sequenceIndex * staggerMs;
    let intervalId: ReturnType<typeof setInterval> | undefined;

    const startTimer = window.setTimeout(() => {
      tick();
      intervalId = setInterval(tick, stepIntervalMs);
    }, phase);

    return () => {
      clearTimeout(startTimer);
      if (intervalId) clearInterval(intervalId);
      node.removeEventListener('pointerenter', onEnter);
      node.removeEventListener('pointerleave', onLeave);
      node.removeEventListener('focusin', onEnter);
      node.removeEventListener('focusout', onLeave);
    };
  }, [scrollerRef, sequenceIndex, stepIntervalMs, staggerMs, stepRatio, enabled]);

  return {
    /** Call while the user drags the strip so auto-scroll does not fight them. */
    setDragging: (dragging: boolean) => {
      draggingRef.current = dragging;
    },
  };
}
