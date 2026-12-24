import Link from 'next/link';
import { useRouter } from 'next/router';
/**
 * TopBar Navigation Component
 */
import React, { useState, useEffect } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { PROJECT_REPOSITORY_URL } from '@/constants/projectLinks';
import { useMobileSidebarSelector } from '@/stores/useNavigationStore';

import { CustomizerAppMenu } from './CustomizerAppMenu';
import { getGameplayNavItems } from './gameplayNavItems';
import { MekStationBrand } from './MekStationBrand';
import { DropdownMenu, NavLink, type NavItemConfig } from './TopBarMenu';
import { MobileMenu } from './TopBarMobileMenu';

type DropdownId = 'browse' | 'tools' | 'gameplay' | 'history' | null;

const TopBar: React.FC = () => {
  const router = useRouter();
  const isMobileOpen = useMobileSidebarSelector((state) => state.isOpen);
  const openMobile = useMobileSidebarSelector((state) => state.open);
  const closeMobile = useMobileSidebarSelector((state) => state.close);

  // Single state to track which dropdown is open (only one at a time)
  const [openDropdown, setOpenDropdown] = useState<DropdownId>(null);

  // Close dropdown on route change
  useEffect(() => {
    const handleRouteChange = () => setOpenDropdown(null);
    router.events.on('routeChangeComplete', handleRouteChange);
    return () => router.events.off('routeChangeComplete', handleRouteChange);
  }, [router.events]);

  // Check if a path is active
  const isPathActive = (href: string): boolean => {
    if (href === '/') {
      return router.pathname === '/';
    }
    return router.pathname.startsWith(href);
  };

  // Navigation config
  const browseItems: NavItemConfig[] = [
    { href: '/units', icon: <AppIcon name="mech" />, label: 'My Units' },
    { href: '/compendium', icon: <AppIcon name="book" />, label: 'Compendium' },
  ];

  const toolsItems: NavItemConfig[] = [
    {
      href: '/customizer',
      icon: <AppIcon name="customizer" />,
      label: 'Customizer',
    },
    { href: '/compare', icon: <AppIcon name="compare" />, label: 'Compare' },
  ];

  const gameplayItems: NavItemConfig[] = getGameplayNavItems();

  const historyItems: NavItemConfig[] = [
    {
      href: '/audit/timeline',
      icon: <AppIcon name="clock" />,
      label: 'Timeline',
    },
    {
      href: '/replay-library',
      icon: <AppIcon name="play" />,
      label: 'Replay Library',
    },
  ];

  // Check if any items in a section are active
  const isAnyBrowseActive = browseItems.some((item) => isPathActive(item.href));
  const isAnyToolsActive = toolsItems.some((item) => isPathActive(item.href));
  const isAnyGameplayActive = gameplayItems.some((item) =>
    isPathActive(item.href),
  );
  const isAnyHistoryActive = historyItems.some((item) =>
    isPathActive(item.href),
  );

  if (router.pathname.startsWith('/customizer')) {
    return (
      <header
        className="bg-surface-base border-border-theme relative z-40 flex h-14 shrink-0 items-center gap-1 border-b px-1 max-sm:[--spacing:4px] sm:px-2 md:h-12 md:gap-0 print:hidden"
        data-testid="customizer-command-header"
      >
        <CustomizerAppMenu
          groups={[
            { label: 'Browse', items: browseItems },
            { label: 'Tools', items: toolsItems },
            { label: 'Gameplay', items: gameplayItems },
            { label: 'History', items: historyItems },
          ]}
        />
        <div
          id="customizer-command-bar"
          className="flex h-full min-w-0 flex-1 items-center md:ml-1"
        />
        <div
          id="customizer-workspace-controls"
          className="flex shrink-0 items-center"
        />
      </header>
    );
  }

  return (
    <>
      <header
        className="bg-surface-base border-border-theme-subtle sticky top-0 z-40 h-14 border-b print:hidden"
        data-testid="app-top-bar"
      >
        <div className="flex h-full items-center px-4">
          {/* Left: Logo + Brand */}
          <Link
            prefetch={false}
            href="/"
            className="focus-visible:outline-accent flex min-h-[44px] shrink-0 items-center transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <MekStationBrand />
          </Link>

          {/* Center: Desktop Navigation (with labels) */}
          <nav className="hidden flex-1 items-center justify-center gap-1 lg:flex">
            <NavLink
              href="/"
              icon={<AppIcon name="home" />}
              label="Dashboard"
              isActive={isPathActive('/')}
            />
            <DropdownMenu
              label="Browse"
              icon={<AppIcon name="book" />}
              items={browseItems}
              isAnyActive={isAnyBrowseActive}
              isPathActive={isPathActive}
              isOpen={openDropdown === 'browse'}
              onOpen={() => setOpenDropdown('browse')}
              onClose={() => setOpenDropdown(null)}
            />
            <DropdownMenu
              label="Tools"
              icon={<AppIcon name="customizer" />}
              items={toolsItems}
              isAnyActive={isAnyToolsActive}
              isPathActive={isPathActive}
              isOpen={openDropdown === 'tools'}
              onOpen={() => setOpenDropdown('tools')}
              onClose={() => setOpenDropdown(null)}
            />
            <DropdownMenu
              label="Gameplay"
              icon={<AppIcon name="gameplay" />}
              items={gameplayItems}
              isAnyActive={isAnyGameplayActive}
              isPathActive={isPathActive}
              isOpen={openDropdown === 'gameplay'}
              onOpen={() => setOpenDropdown('gameplay')}
              onClose={() => setOpenDropdown(null)}
            />
            <DropdownMenu
              label="History"
              icon={<AppIcon name="clock" />}
              items={historyItems}
              isAnyActive={isAnyHistoryActive}
              isPathActive={isPathActive}
              isOpen={openDropdown === 'history'}
              onOpen={() => setOpenDropdown('history')}
              onClose={() => setOpenDropdown(null)}
            />
          </nav>

          {/* Center: Tablet Navigation (icons only) */}
          <nav className="hidden flex-1 items-center justify-center gap-1 md:flex lg:hidden">
            <NavLink
              href="/"
              icon={<AppIcon name="home" />}
              label="Dashboard"
              isActive={isPathActive('/')}
              iconOnly
            />
            <DropdownMenu
              label="Browse"
              icon={<AppIcon name="book" />}
              items={browseItems}
              isAnyActive={isAnyBrowseActive}
              isPathActive={isPathActive}
              isOpen={openDropdown === 'browse'}
              onOpen={() => setOpenDropdown('browse')}
              onClose={() => setOpenDropdown(null)}
              iconOnly
            />
            <DropdownMenu
              label="Tools"
              icon={<AppIcon name="customizer" />}
              items={toolsItems}
              isAnyActive={isAnyToolsActive}
              isPathActive={isPathActive}
              isOpen={openDropdown === 'tools'}
              onOpen={() => setOpenDropdown('tools')}
              onClose={() => setOpenDropdown(null)}
              iconOnly
            />
            <DropdownMenu
              label="Gameplay"
              icon={<AppIcon name="gameplay" />}
              items={gameplayItems}
              isAnyActive={isAnyGameplayActive}
              isPathActive={isPathActive}
              isOpen={openDropdown === 'gameplay'}
              onOpen={() => setOpenDropdown('gameplay')}
              onClose={() => setOpenDropdown(null)}
              iconOnly
            />
            <DropdownMenu
              label="History"
              icon={<AppIcon name="clock" />}
              items={historyItems}
              isAnyActive={isAnyHistoryActive}
              isPathActive={isPathActive}
              isOpen={openDropdown === 'history'}
              onOpen={() => setOpenDropdown('history')}
              onClose={() => setOpenDropdown(null)}
              iconOnly
            />
          </nav>

          {/* Right: Actions */}
          <div className="ml-auto flex flex-shrink-0 items-center gap-1">
            {/* Desktop/Tablet: Settings and GitHub */}
            <div className="hidden items-center gap-1 md:flex">
              <Link
                prefetch={false}
                href="/settings"
                className={`rounded-lg p-2 transition-colors duration-150 ${
                  isPathActive('/settings')
                    ? 'text-accent bg-accent/10'
                    : 'text-text-theme-secondary hover:text-text-theme-primary hover:bg-surface-raised/50'
                } `}
                aria-label="Settings"
              >
                <AppIcon name="settings" />
              </Link>
              <a
                href={PROJECT_REPOSITORY_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-text-theme-secondary hover:text-text-theme-primary hover:bg-surface-raised/50 rounded-lg p-2 transition-colors"
                aria-label="GitHub"
              >
                <AppIcon name="github" />
              </a>
            </div>

            {/* Mobile: Hamburger */}
            <button
              onClick={openMobile}
              className="text-text-theme-secondary hover:text-text-theme-primary hover:bg-surface-raised/50 flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg p-2 transition-colors md:hidden"
              aria-label="Open menu"
            >
              <AppIcon name="menu" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Menu */}
      <MobileMenu
        isOpen={isMobileOpen}
        onClose={closeMobile}
        navConfig={{
          browse: browseItems,
          tools: toolsItems,
          gameplay: gameplayItems,
          history: historyItems,
        }}
        isPathActive={isPathActive}
      />
    </>
  );
};

export default TopBar;
