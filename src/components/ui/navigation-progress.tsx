'use client';

import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * A slim top progress bar that appears the moment a link is clicked, so the
 * page never feels frozen while the next route's data and JS are loading.
 *
 * The bar follows the familiar "creep to 90% then snap to 100%" pattern and
 * disappears once the URL (or pathname) actually changes.
 */

const SAFETY_TIMEOUT_MS = 12_000;
const TICK_MS = 180;

function isPlainLeftClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** Returns true when the anchor will trigger an in-app route change. */
function isInternalNavigation(anchor: HTMLAnchorElement): boolean {
  if (anchor.hasAttribute('download')) return false;
  if (anchor.dataset.noProgress !== undefined) return false;
  if (anchor.target && anchor.target !== '_self') return false;

  const href = anchor.getAttribute('href');
  if (!href || href.startsWith('#')) return false;

  let url: URL;
  try {
    url = new URL(href, window.location.href);
  } catch {
    return false;
  }

  if (url.origin !== window.location.origin) return false;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;

  // Same page (only the hash differs) — no route change happens.
  if (url.pathname === window.location.pathname && url.search === window.location.search) {
    return false;
  }

  return true;
}

export function NavigationProgress() {
  const pathname = usePathname();
  const [active, setActive] = useState(false);
  const [progress, setProgress] = useState(0);

  const startedRef = useRef(false);
  const originRef = useRef('');
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hideRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const safetyRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (tickRef.current) clearInterval(tickRef.current);
    if (hideRef.current) clearTimeout(hideRef.current);
    if (safetyRef.current) clearTimeout(safetyRef.current);
    tickRef.current = null;
    hideRef.current = null;
    safetyRef.current = null;
  }, []);

  const finish = useCallback(() => {
    if (!startedRef.current) return;
    startedRef.current = false;
    clearTimers();
    setProgress(100);
    hideRef.current = setTimeout(() => {
      setActive(false);
      setProgress(0);
    }, 260);
  }, [clearTimers]);

  const start = useCallback(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    originRef.current = window.location.pathname + window.location.search;

    clearTimers();
    setActive(true);
    setProgress(8);

    tickRef.current = setInterval(() => {
      // The URL has moved on — the new route is rendering.
      if (window.location.pathname + window.location.search !== originRef.current) {
        finish();
        return;
      }
      setProgress((value) => (value >= 90 ? 90 : value + Math.max(0.5, (90 - value) * 0.12)));
    }, TICK_MS);

    safetyRef.current = setTimeout(finish, SAFETY_TIMEOUT_MS);
  }, [clearTimers, finish]);

  // Begin on any in-app link click (capture phase, before Next's handler).
  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (!isPlainLeftClick(event)) return;
      if (event.defaultPrevented) return;

      const target = event.target as Element | null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (!isInternalNavigation(anchor)) return;

      start();
    }

    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [start]);

  // Complete when App Router commits the new pathname.
  useEffect(() => {
    finish();
  }, [pathname, finish]);

  useEffect(() => clearTimers, [clearTimers]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[9999] h-[3px] overflow-hidden"
    >
      <div
        className="h-full origin-left bg-blue-600 shadow-[0_0_10px_rgba(37,99,235,0.75)] transition-[transform,opacity] duration-200 ease-out"
        style={{
          transform: `scaleX(${progress / 100})`,
          opacity: active ? 1 : 0,
        }}
      />
    </div>
  );
}
