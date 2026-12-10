import { ProductGridSkeleton } from '@/components/products/ProductCardSkeleton';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Shared route-level skeletons. These are rendered instantly by Next.js
 * `loading.tsx` boundaries while the next page's data / JS is streaming in,
 * which keeps navigation from feeling frozen.
 */

function BreadcrumbSkeleton() {
  return (
    <div className="border-b bg-white">
      <div className="mx-auto flex max-w-[1400px] items-center gap-2 px-4 py-3">
        <Skeleton className="h-3 w-12" />
        <Skeleton className="h-3 w-3" />
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-3 w-3" />
        <Skeleton className="h-3 w-28" />
      </div>
    </div>
  );
}

function FilterPanelSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-10 w-full" />
      {Array.from({ length: 4 }, (_, block) => (
        <div key={block} className="space-y-3 rounded-lg border border-gray-200 bg-white p-4">
          <Skeleton className="h-4 w-28" />
          <div className="space-y-2">
            <Skeleton className="h-3 w-5/6" />
            <Skeleton className="h-3 w-3/4" />
            <Skeleton className="h-3 w-4/5" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

function ListingToolbarSkeleton() {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white p-3 shadow-sm">
      <Skeleton className="h-4 w-28" />
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-8 w-20" />
        <Skeleton className="h-8 w-28" />
        <Skeleton className="h-8 w-16" />
      </div>
    </div>
  );
}

interface ListingSkeletonProps {
  /** Show the left filter column (desktop only). */
  withSidebar?: boolean;
  /** Number of product cards to draw. */
  count?: number;
}

/** Matches the product listing layout: breadcrumb, heading, filters, grid. */
export function ListingSkeleton({ withSidebar = true, count = 8 }: ListingSkeletonProps) {
  return (
    <div className="min-h-screen bg-gray-50" aria-busy="true" aria-label="Loading page">
      <BreadcrumbSkeleton />

      <div className="border-b bg-white">
        <div className="mx-auto max-w-[1400px] px-4 py-6">
          <Skeleton className="h-7 w-80 max-w-full" />
          <div className="mt-3 space-y-2">
            <Skeleton className="h-3 w-full max-w-3xl" />
            <Skeleton className="h-3 w-4/5 max-w-2xl" />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-8 w-24 rounded-full" />
            ))}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1400px] px-4 py-6">
        <div className="flex gap-6">
          {withSidebar && (
            <div className="hidden w-[280px] flex-shrink-0 lg:block">
              <FilterPanelSkeleton />
            </div>
          )}

          <div className="min-w-0 flex-1">
            <ListingToolbarSkeleton />
            <ProductGridSkeleton count={count} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Generic shell for pages that are not a product listing. */
export function PageSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="min-h-screen bg-gray-50" aria-busy="true" aria-label="Loading page">
      <div className="border-b bg-white">
        <div className="mx-auto max-w-[1400px] px-4 py-6">
          <Skeleton className="h-6 w-56 max-w-full" />
          <Skeleton className="mt-3 h-3 w-96 max-w-full" />
        </div>
      </div>

      <div className="mx-auto max-w-[1400px] space-y-4 px-4 py-6">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="rounded-lg border border-gray-200 bg-white p-5">
            <Skeleton className="h-4 w-40" />
            <div className="mt-3 space-y-2">
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-11/12" />
              <Skeleton className="h-3 w-3/4" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
