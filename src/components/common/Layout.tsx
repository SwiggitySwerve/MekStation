import Head from 'next/head';
import React, { ReactNode } from 'react';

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
}

const Layout: React.FC<LayoutProps> = ({
  children,
  title,
  pathname,
  topBarComponent,
  secondarySidebar,
}) => {
  // This Head renders before the page subtree, so a page's own
  // <Head><title> registers later and keeps its more specific title.
  const documentTitle = title ?? resolveRouteDocumentTitle(pathname);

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

      <div className="bg-surface-deep flex h-screen flex-col overflow-hidden">
        {/* Top bar navigation */}
        {topBarComponent}

        {/* Main content area */}
        <div className="flex flex-1 overflow-hidden">
          {/* Optional page-specific secondary sidebar */}
          {secondarySidebar && (
            <aside className="bg-surface-base border-border-theme-subtle w-64 overflow-auto border-r print:hidden">
              {secondarySidebar}
            </aside>
          )}

          {/* Main content */}
          <main className="bg-surface-deep flex-1 scroll-pb-[calc(5rem+env(safe-area-inset-bottom,0px))] overflow-auto pb-[calc(5rem+env(safe-area-inset-bottom,0px))] md:scroll-pb-0 md:pb-0">
            {children}
          </main>
        </div>

        {/* Mobile bottom navigation */}
        <MobileBottomNav />
      </div>
    </>
  );
};

export default Layout;
