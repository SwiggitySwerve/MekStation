import Link from 'next/link';
import { useRouter } from 'next/router';
import React, { ReactElement, useEffect, useRef } from 'react';

import { APP_VERSION_LABEL } from '@/constants/appVersion';
import { PROJECT_REPOSITORY_URL } from '@/constants/projectLinks';
import { trapFocus } from '@/utils/accessibility';

import type { NavItemConfig } from './TopBarMenu';

import {
  MekStationIcon,
  HomeIcon,
  GearIcon,
  GithubIcon,
  CloseIcon,
} from './icons/NavigationIcons';

export { PROJECT_REPOSITORY_URL };

export function MobileMenu({
  isOpen,
  onClose,
  navConfig,
  isPathActive,
}: {
  isOpen: boolean;
  onClose: () => void;
  navConfig: {
    browse: NavItemConfig[];
    tools: NavItemConfig[];
    gameplay: NavItemConfig[];
    history: NavItemConfig[];
  };
  isPathActive: (href: string) => boolean;
}): ReactElement | null {
  const router = useRouter();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const handleRouteChange = () => onClose();
    router.events.on('routeChangeComplete', handleRouteChange);
    return () => router.events.off('routeChangeComplete', handleRouteChange);
  }, [router.events, onClose]);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = '';
      };
    }
  }, [isOpen]);

  // Modal keyboard contract: focus enters on open, Tab stays inside, Escape
  // closes, and focus returns to the opener (the hamburger) on close.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;

    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    closeButtonRef.current?.focus();
    const releaseTrap = trapFocus(dialog);

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      releaseTrap();
      if (opener?.isConnected) opener.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const renderSection = (title: string, items: NavItemConfig[]) => (
    <div className="py-2">
      <div className="px-4 py-2">
        <span className="text-text-theme-muted text-[10px] font-semibold tracking-wider uppercase">
          {title}
        </span>
      </div>
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          prefetch={item.prefetch}
          className={`flex items-center gap-3 px-4 py-3 text-sm transition-colors duration-150 ${
            isPathActive(item.href)
              ? 'text-accent bg-accent/10'
              : 'text-text-theme-secondary hover:text-text-theme-primary hover:bg-surface-raised/50'
          } `}
        >
          <span className="h-5 w-5 flex-shrink-0">{item.icon}</span>
          <span>{item.label}</span>
          {item.badge}
        </Link>
      ))}
    </div>
  );

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/50 md:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        // PT-008: stable selector for the mobile-navigation Playwright suite.
        // The old `locator('aside')` selector matched the now-removed desktop
        // secondary-sidebar element; this menu is a `<div><nav>` overlay.
        data-testid="mobile-menu"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Mobile menu"
        className="bg-surface-deep fixed inset-0 z-50 flex flex-col md:hidden"
      >
        <div className="border-border-theme-subtle bg-surface-base flex h-14 items-center justify-between border-b px-4">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border-b-2 border-cyan-400/60 bg-[#3a3a3c] shadow-lg shadow-cyan-900/30">
              <MekStationIcon />
            </div>
            <span className="text-text-theme-primary text-base font-bold">
              MekStation
            </span>
          </div>
          <button
            ref={closeButtonRef}
            onClick={onClose}
            className="text-text-theme-secondary hover:text-text-theme-primary hover:bg-surface-raised/50 rounded-lg p-2 transition-colors"
            aria-label="Close menu"
          >
            <CloseIcon />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-2">
          <Link
            href="/"
            className={`flex items-center gap-3 px-4 py-3 text-sm transition-colors duration-150 ${
              isPathActive('/')
                ? 'text-accent bg-accent/10'
                : 'text-text-theme-secondary hover:text-text-theme-primary hover:bg-surface-raised/50'
            } `}
          >
            <span className="h-5 w-5">
              <HomeIcon />
            </span>
            <span>Dashboard</span>
          </Link>

          <div className="border-border-theme-subtle mx-4 my-2 border-t" />

          {renderSection('Browse', navConfig.browse)}

          <div className="border-border-theme-subtle mx-4 my-2 border-t" />

          {renderSection('Tools', navConfig.tools)}

          <div className="border-border-theme-subtle mx-4 my-2 border-t" />

          {renderSection('Gameplay', navConfig.gameplay)}

          <div className="border-border-theme-subtle mx-4 my-2 border-t" />

          {renderSection('History', navConfig.history)}

          <div className="border-border-theme-subtle mx-4 my-2 border-t" />

          <Link
            href="/settings"
            className={`flex items-center gap-3 px-4 py-3 text-sm transition-colors duration-150 ${
              isPathActive('/settings')
                ? 'text-accent bg-accent/10'
                : 'text-text-theme-secondary hover:text-text-theme-primary hover:bg-surface-raised/50'
            } `}
          >
            <span className="h-5 w-5">
              <GearIcon />
            </span>
            <span>Settings</span>
          </Link>
        </nav>

        <div className="border-border-theme-subtle border-t px-4 py-3">
          <div className="text-text-theme-muted flex items-center justify-between text-xs">
            <span>{APP_VERSION_LABEL}</span>
            <a
              href={PROJECT_REPOSITORY_URL}
              aria-label="GitHub"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-accent transition-colors"
            >
              <GithubIcon />
            </a>
          </div>
        </div>
      </div>
    </>
  );
}
