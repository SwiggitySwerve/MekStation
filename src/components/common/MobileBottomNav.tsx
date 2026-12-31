import Link from 'next/link';
import { useRouter } from 'next/router';
/**
 * MobileBottomNav Component
 * Persistent bottom navigation for mobile devices (md:hidden).
 */
import React, { ReactElement } from 'react';

import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { AppIcon } from '@/components/ui/AppIcon';
import { useMobileSidebarStore } from '@/stores/useNavigationStore';

interface NavItem {
  label: string;
  href: string;
  icon: ReactElement;
  matchPaths: string[];
}

const navItems: NavItem[] = [
  {
    label: 'Home',
    href: '/',
    icon: <AppIcon name="home" />,
    matchPaths: ['/'],
  },
  {
    label: 'Browse',
    href: '/compendium',
    icon: <AppIcon name="book" />,
    matchPaths: ['/compendium', '/units'],
  },
  {
    label: 'Gameplay',
    href: '/gameplay',
    icon: <AppIcon name="gameplay" />,
    matchPaths: ['/gameplay'],
  },
  {
    label: 'Multiplayer',
    href: '/multiplayer',
    // A group of pilots, so Multiplayer reads apart from Gameplay's puzzle piece.
    icon: <AppIcon name="players" />,
    matchPaths: ['/multiplayer'],
  },
  {
    label: 'Settings',
    href: '/settings',
    icon: <AppIcon name="settings" />,
    matchPaths: ['/settings'],
  },
];

export function MobileBottomNav(): ReactElement {
  const router = useRouter();
  const isMobileMenuOpen = useMobileSidebarStore((state) => state.isOpen);
  const isUnitCustomizer = /^\/customizer\/[^/?#]+/.test(router.asPath ?? '');

  if (isMobileMenuOpen) {
    return <></>;
  }

  const isActive = (item: NavItem): boolean => {
    if (item.href === '/' && router.pathname === '/') {
      return true;
    }
    return item.matchPaths.some(
      (path) => path !== '/' && router.pathname.startsWith(path),
    );
  };

  return (
    <nav
      // One layer below dialogs and the full-screen menu, which cover it.
      className={`bg-surface-base border-edge-box fixed right-0 bottom-0 left-0 z-40 border-t md:hidden ${isUnitCustomizer ? 'max-sm:hidden' : ''}`}
      data-menu-avoid
      role="navigation"
      aria-label="Mobile navigation"
    >
      <div
        className="grid grid-cols-5 items-stretch"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        {/* The Preview badge sits under its label. It shares the same icon
            and label baselines as the links on either side. */}
        {navItems.map((item) => {
          const active = isActive(item);
          return (
            <Link
              prefetch={false}
              key={item.href}
              href={item.href}
              className={`relative flex min-h-[56px] min-w-0 flex-col items-center justify-start pt-[6px] pb-[4px] transition-colors duration-150 ${
                active
                  ? 'text-accent'
                  : 'text-text-theme-secondary active:text-text-theme-primary'
              } `}
              aria-current={active ? 'page' : undefined}
            >
              {active && (
                <div className="bg-accent absolute top-0 left-1/2 h-0.5 w-8 -translate-x-1/2 rounded-full" />
              )}
              <div className="mb-[2px] grid size-[24px] place-items-center">
                {item.icon}
              </div>
              <span className="flex max-w-full flex-col items-center text-center text-xs leading-tight font-normal [overflow-wrap:anywhere] whitespace-normal">
                {item.label}
                {item.href === '/multiplayer' && (
                  <ModeAvailabilityNotice mode="hosted" compact inlineBadge />
                )}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
