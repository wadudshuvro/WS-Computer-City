import Link from 'next/link';
import { Gift, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SHOW_LIVE_LOGO, TEST_LOGO_TEXT } from '@/lib/brandDisplay';
import { MegaMenu } from './MegaMenu';
import { HeaderCartButton } from './HeaderCartButton';
import { HeaderSearch } from './HeaderSearch';
import { MobileMenuDrawer } from './MobileMenuDrawer';
import { SiteLogo } from './SiteLogo';

export function Header({ showMobileSearch = false }: { showMobileSearch?: boolean }) {
  return (
    <>
    {/* Pinned on mobile/tablet: logo stays put while the page scrolls. */}
    <header className="sticky top-0 z-[210] overflow-visible bg-sidebar text-sidebar-foreground lg:static">
      <div className="container mx-auto px-4">
        <div className="grid h-14 grid-cols-[1fr_auto_1fr] items-center gap-2 lg:flex lg:h-[72px] lg:gap-8">
          {/* Balances the actions on the right so the logo sits centered. */}
          <MobileMenuDrawer />

          <Link href="/" className="shrink-0 justify-self-center lg:justify-self-auto">
            {SHOW_LIVE_LOGO ? (
              <SiteLogo variant="white" priority className="h-9 sm:h-10 lg:h-[44px]" />
            ) : (
              <span className="whitespace-nowrap text-base font-medium text-white">
                {TEST_LOGO_TEXT}
              </span>
            )}
          </Link>

          <div className="hidden min-w-0 flex-1 lg:flex">
            <HeaderSearch />
          </div>

          <nav className="hidden shrink-0 items-center gap-5 lg:flex">
            <Link
              href="/products?category=components"
              className="flex items-center gap-2 text-sidebar-foreground hover:text-white"
            >
              <Gift className="h-5 w-5 shrink-0" />
              <span className="leading-tight">
                <span className="block text-sm font-medium">Offers</span>
                <span className="block text-[11px] text-sidebar-foreground/70">
                  Latest Offers
                </span>
              </span>
            </Link>

            <Link
              href="/admin/login"
              className="flex items-center gap-2 text-sidebar-foreground hover:text-white"
            >
              <User className="h-5 w-5 shrink-0" />
              <span className="leading-tight">
                <span className="block text-sm font-medium">Account</span>
                <span className="block text-[11px] text-sidebar-foreground/70">
                  Register or Login
                </span>
              </span>
            </Link>

            <HeaderCartButton />

            <Link
              href="/pc-builder"
              className="inline-flex h-9 items-center rounded-full bg-white px-4 text-sm font-semibold text-gray-900 hover:bg-gray-100"
            >
              PC Builder
            </Link>
          </nav>

          <div className="flex shrink-0 items-center gap-1 justify-self-end lg:hidden">
            <HeaderCartButton />
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 text-sidebar-foreground hover:bg-sidebar-muted hover:text-white"
              asChild
            >
              <Link href="/admin/login" aria-label="Account">
                <User className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>
      </div>

    </header>

    {/* Home only: search sits under the logo bar and scrolls away on its own. */}
    {showMobileSearch && (
      <div className="bg-sidebar px-4 pb-3 lg:hidden">
        <div className="container mx-auto">
          <HeaderSearch />
        </div>
      </div>
    )}

    <MegaMenu />
    </>
  );
}
