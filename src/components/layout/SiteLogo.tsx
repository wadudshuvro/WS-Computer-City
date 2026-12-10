import { cn } from '@/lib/utils';

/** Vector wordmark — stays sharp at any size (no PNG compression halos). */
export function SiteLogo({
  variant = 'white',
  className,
  priority = false,
}: {
  variant?: 'white' | 'dark';
  className?: string;
  priority?: boolean;
}) {
  const src = variant === 'white' ? '/logo-white.svg' : '/logo.svg';
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt="LogicBay BD"
      width={742}
      height={245}
      decoding="async"
      fetchPriority={priority ? 'high' : undefined}
      className={cn('h-auto w-auto max-w-none select-none', className)}
    />
  );
}
