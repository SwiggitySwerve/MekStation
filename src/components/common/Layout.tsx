import Head from 'next/head';
import React, {
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useMobileSidebarStore } from '@/stores/useNavigationStore';

import {
  BattleViewportContext,
  IBattleViewportController,
} from './BattleViewport';
import { MobileBottomNav } from './MobileBottomNav';
import { resolveRouteDocumentTitle } from './routeDocumentTitle';

interface LayoutProps {
  children: ReactNode;
  /** Explicit browser title; overrides the route-derived fallback. */
  title?: string;
  /** Route pattern (`router.pathname`) used to derive the fallback title. */
  pathname?: string;
  topBarComponent?: ReactNode; // Global top bar navigation component
  secondarySidebar?: ReactNode; // Optional page-specific sidebar
  installPrompt?: ReactNode; // Floating offer to install the app
}

const Layout: React.FC<LayoutProps> = ({
  children,
  title,
  pathname,
  topBarComponent,
  secondarySidebar,
  installPrompt,
}) => {
  // This Head renders before the page subtree, so a page's own
  // <Head><title> registers later and keeps its more specific title.
  const documentTitle = title ?? resolveRouteDocumentTitle(pathname);

  // Mounted battle surfaces claim the immersive viewport through
  // useBattleViewport(); navigation returns once every claim is released.
  const [battleClaims, setBattleClaims] = useState(0);
  const [immersiveClaims, setImmersiveClaims] = useState(0);
  const acquire = useCallback((claimsViewport: boolean) => {
    const viewport = claimsViewport ? 1 : 0;
    setBattleClaims((count) => count + 1);
    setImmersiveClaims((count) => count + viewport);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      setBattleClaims((count) => Math.max(0, count - 1));
      setImmersiveClaims((count) => Math.max(0, count - viewport));
    };
  }, []);
  const battleViewport = useMemo<IBattleViewportController>(
    () => ({ acquire }),
    [acquire],
  );
  const immersive = immersiveClaims > 0;

  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!immersive) return undefined;
    // The top bar's mobile menu is hidden with it; close it so it does not
    // reappear open when navigation returns.
    useMobileSidebarStore.getState().close();
    const main = mainRef.current;
    const savedScrollTop = main?.scrollTop ?? 0;
    if (main) main.scrollTop = 0;
    return () => {
      if (main) main.scrollTop = savedScrollTop;
    };
  }, [immersive]);

  return (
    <>
      <Head>
        <title>{documentTitle}</title>
        <meta charSet="utf-8" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover"
        />
      </Head>

      <div
        className={`bg-surface-deep flex h-screen flex-col overflow-hidden ${
          immersive ? 'overscroll-none supports-[height:100dvh]:h-dvh' : ''
        }`}
        data-battle-viewport={immersive ? 'immersive' : undefined}
      >
        {/* Top bar navigation (with its sibling mobile menu) */}
        {immersive ? null : topBarComponent}

        {/* Main content area */}
        <div className="flex flex-1 overflow-hidden">
          {/* Optional page-specific secondary sidebar */}
          {secondarySidebar && (
            <aside className="bg-surface-base border-border-theme-subtle w-64 overflow-auto border-r print:hidden">
              {secondarySidebar}
            </aside>
          )}

          {/* Main content. Positioned, so hidden text far down a page scrolls
            with it instead of making the document longer. On a phone, focus
            and scrolling stop above the navigation and a MatchActionBar. */}
          <main
            ref={mainRef}
            className={
              immersive
                ? 'bg-surface-deep relative flex-1 overflow-hidden overscroll-none'
                : 'bg-surface-deep relative flex-1 scroll-pb-[calc(5rem+env(safe-area-inset-bottom,0px))] overflow-auto pb-[calc(5rem+env(safe-area-inset-bottom,0px))] max-md:has-[[data-action-bar]]:scroll-pb-[calc(13rem+env(safe-area-inset-bottom,0px))] md:scroll-pb-0 md:pb-0'
            }
          >
            <BattleViewportContext.Provider value={battleViewport}>
              {children}
            </BattleViewportContext.Provider>
          </main>
        </div>

        {/* Mobile bottom navigation */}
        {immersive ? null : <MobileBottomNav />}

        {/* Hidden, not unmounted, during a battle: the browser offers the
            installation once and the prompt holds that offer. */}
        <div hidden={battleClaims > 0}>{installPrompt}</div>
      </div>
    </>
  );
};

export default Layout;
