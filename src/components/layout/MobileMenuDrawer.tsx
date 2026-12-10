'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Menu, Minus, Plus, X } from 'lucide-react';
import { enrichMenuWithBrandFlyouts } from '@/lib/componentBrandMenu';
import { FALLBACK_MENU_TREE, resolveMenuHref, type MenuTreeItem } from '@/lib/menu';

type Expanded = Record<string, boolean>;

function DrawerNode({
  item,
  topSlug,
  parentSlug,
  depth,
  expanded,
  onToggle,
  onNavigate,
}: {
  item: MenuTreeItem;
  topSlug: string;
  parentSlug?: string;
  depth: number;
  expanded: Expanded;
  onToggle: (id: string) => void;
  onNavigate: () => void;
}) {
  const hasChildren = item.children.length > 0;
  const isOpen = Boolean(expanded[item.id]);
  const href = resolveMenuHref(item, topSlug, parentSlug);
  const indent = ['pl-4', 'pl-8', 'pl-11'][Math.min(depth, 2)];
  const rowClass = `flex w-full items-center justify-between gap-2 ${indent} py-3 pr-4 text-left text-[15px] leading-none transition-colors`;

  return (
    <li className="border-b border-gray-100">
      {hasChildren ? (
        <button
          type="button"
          onClick={() => onToggle(item.id)}
          aria-expanded={isOpen}
          className={`${rowClass} font-medium ${isOpen ? 'text-nav' : 'text-gray-800'}`}
        >
          <span>{item.name}</span>
          {isOpen ? (
            <Minus className="h-4 w-4 shrink-0" aria-hidden />
          ) : (
            <Plus className="h-4 w-4 shrink-0" aria-hidden />
          )}
        </button>
      ) : (
        <Link
          href={href}
          onClick={onNavigate}
          className={`${rowClass} font-normal text-gray-800 hover:text-nav`}
        >
          {item.name}
        </Link>
      )}

      {hasChildren && (
        /* 0fr → 1fr animates the height without measuring it. */
        <div
          className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${
            isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
          }`}
          inert={!isOpen}
        >
          <div className="overflow-hidden">
            <ul className="bg-gray-50/70">
              {item.children.map((child) => (
                <DrawerNode
                  key={child.id}
                  item={child}
                  topSlug={topSlug}
                  parentSlug={depth === 0 ? topSlug : item.slug}
                  depth={depth + 1}
                  expanded={expanded}
                  onToggle={onToggle}
                  onNavigate={onNavigate}
                />
              ))}
            </ul>
          </div>
        </div>
      )}
    </li>
  );
}

export function MobileMenuDrawer() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState<MenuTreeItem[]>(() =>
    enrichMenuWithBrandFlyouts(FALLBACK_MENU_TREE)
  );
  const [expanded, setExpanded] = useState<Expanded>({});
  const loadedRef = useRef(false);

  // Only pay for the menu request once the drawer is actually opened.
  useEffect(() => {
    if (!open || loadedRef.current) return;
    loadedRef.current = true;
    let cancelled = false;
    fetch('/api/menus')
      .then((res) => res.json())
      .then((json) => {
        if (!cancelled && Array.isArray(json.data) && json.data.length > 0) {
          setMenu(enrichMenuWithBrandFlyouts(json.data));
        }
      })
      .catch(() => {
        /* keep fallback */
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const toggle = (id: string) => setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  const close = () => setOpen(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open menu"
        aria-expanded={open}
        className="flex h-10 w-10 items-center justify-center justify-self-start rounded-md text-sidebar-foreground transition-colors hover:bg-sidebar-muted hover:text-white lg:hidden"
      >
        <Menu className="h-6 w-6" />
      </button>

      <div
        className={`fixed inset-0 z-[500] lg:hidden ${open ? '' : 'pointer-events-none'}`}
        aria-hidden={!open}
        inert={!open}
      >
        <div
          onClick={close}
          className={`absolute inset-0 bg-black/50 transition-opacity duration-300 ${
            open ? 'opacity-100' : 'opacity-0'
          }`}
        />

        <div
          role="dialog"
          aria-modal="true"
          aria-label="Main menu"
          className={`absolute inset-y-0 left-0 flex w-[85%] max-w-[360px] flex-col bg-white text-gray-900 shadow-2xl transition-transform duration-300 ease-in-out ${
            open ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-gray-200 px-4">
            <span className="text-sm font-semibold uppercase tracking-wider text-gray-500">
              Menu
            </span>
            <button
              type="button"
              onClick={close}
              aria-label="Close menu"
              className="flex h-9 w-9 items-center justify-center rounded-md text-gray-600 hover:bg-gray-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto overscroll-contain">
            <ul>
              {menu.map((item) => (
                <DrawerNode
                  key={item.id}
                  item={item}
                  topSlug={item.slug}
                  depth={0}
                  expanded={expanded}
                  onToggle={toggle}
                  onNavigate={close}
                />
              ))}
            </ul>
          </nav>
        </div>
      </div>
    </>
  );
}
