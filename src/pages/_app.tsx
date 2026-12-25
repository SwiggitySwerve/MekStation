import type { AppProps } from 'next/app';

import dynamic from 'next/dynamic';
import { useRouter } from 'next/router';
import { useState, useEffect } from 'react';

import '../styles/globals.css';
// Import only browser-safe services directly to avoid Node.js-only SQLite
import { formulaRegistry } from '@/services/equipment/FormulaRegistry';
import { customFormulaStorage } from '@/services/persistence/customFormulaStorage';
import { getIndexedDBService } from '@/services/persistence/IndexedDBService';
import { logger } from '@/utils/logger';

import { ErrorBoundary } from '../components/common/ErrorBoundary';
import Layout from '../components/common/Layout';
import TopBar from '../components/common/TopBar';
import { GlobalStyleProvider } from '../components/GlobalStyleProvider';
import { InstallPrompt } from '../components/pwa/InstallPrompt';
import '../lib/p2p/localBattleHost';
import { DesktopSettingsProvider } from '../components/settings/DesktopSettingsContext';
import { ToastProvider } from '../components/shared/Toast';
import { useOfflineIndicator } from '../hooks/useOfflineIndicator';
import { useServiceWorker } from '../hooks/useServiceWorker';
import { initializeE2EStores } from '../lib/initializeE2EStores';
import { HomeDoorGate } from '../pages-modules/multiplayer/HomeDoorGate';

formulaRegistry.useStorage(customFormulaStorage);

// Fetched after the page draws; the notices wait in their store until then.
const AwardNotices = dynamic(
  () =>
    import('../components/award/AwardNotices').then(
      (module) => module.AwardNotices,
    ),
  { ssr: false },
);

/**
 * Initialize browser-safe services
 * This avoids importing SQLite which is Node.js-only
 */
async function initializeBrowserServices(): Promise<void> {
  // Initialize IndexedDB (browser-safe)
  await getIndexedDBService().initialize();

  // Initialize equipment registry (browser-safe). No page waits for it here, so
  // its 1.4 MB of code and catalog data loads after the page, not before it.
  const { getEquipmentRegistry } =
    await import('@/services/equipment/EquipmentRegistry');
  const registry = getEquipmentRegistry();
  await registry.initialize();
}

/** Lets the host's other windows get the co-op sign-in this one holds. */
async function shareHostSession(): Promise<void> {
  const { answerHostSessionRequests } =
    await import('../lib/campaign/coop/hostSessionHandover');
  answerHostSessionRequests();
}

function useProductionRouteTransitionRecovery(): void {
  const router = useRouter();

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') {
      return undefined;
    }

    let fallbackTimer: number | undefined;

    const clearFallback = () => {
      if (fallbackTimer) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = undefined;
      }
    };

    const handleRouteChangeStart = (url: string) => {
      clearFallback();

      fallbackTimer = window.setTimeout(() => {
        const targetUrl = new URL(url, window.location.origin);
        window.location.assign(targetUrl.href);
      }, 3000);
    };

    router.events.on('routeChangeStart', handleRouteChangeStart);
    router.events.on('routeChangeComplete', clearFallback);
    router.events.on('routeChangeError', clearFallback);

    return () => {
      clearFallback();
      router.events.off('routeChangeStart', handleRouteChangeStart);
      router.events.off('routeChangeComplete', clearFallback);
      router.events.off('routeChangeError', clearFallback);
    };
  }, [router.events]);
}

/**
 * App content wrapper that uses hooks requiring ToastProvider
 */
function AppContent({
  Component,
  pageProps,
  servicesReady,
}: {
  Component: AppProps['Component'];
  pageProps: Record<string, unknown>;
  servicesReady: boolean;
}): React.ReactElement {
  const router = useRouter();
  const pageKey = router.route || router.pathname;

  // Initialize offline indicator
  useOfflineIndicator();
  useProductionRouteTransitionRecovery();

  // Register service worker
  const sw = useServiceWorker();

  return (
    <ErrorBoundary key={pageKey} componentName={`App:${pageKey}`}>
      <Layout pathname={router.pathname} topBarComponent={<TopBar />}>
        <HomeDoorGate>
          <Component
            key={pageKey}
            {...(pageProps as AppProps['pageProps'])}
            servicesReady={servicesReady}
          />
        </HomeDoorGate>

        {/* Awards a campaign day or battle review granted */}
        <AwardNotices />

        {/* PWA Install Prompt */}
        {sw.isSupported && <InstallPrompt />}
      </Layout>
    </ErrorBoundary>
  );
}

export default function App({
  Component,
  pageProps,
}: AppProps): React.ReactElement {
  const [servicesReady, setServicesReady] = useState(false);
  // The data restore page writes browser storage, so nothing else may run
  // beside it: no services, no screens that save what they hold.
  const bare = useRouter().pathname === '/data-restore';

  // Initialize browser services on app mount
  useEffect(() => {
    if (bare) return;
    initializeBrowserServices()
      .then(() => setServicesReady(true))
      .catch((error) => {
        logger.error('Browser service initialization failed', error);
      });
    shareHostSession().catch((error) => {
      logger.error('Host session sharing failed', error);
    });
  }, [bare]);

  // Expose stores for E2E testing (only when NEXT_PUBLIC_E2E_MODE=true)
  useEffect(() => {
    if (bare) return;
    initializeE2EStores().catch((error) => {
      logger.error('E2E store initialization failed', error);
    });
  }, [bare]);

  if (bare) return <Component {...(pageProps as AppProps['pageProps'])} />;

  return (
    <GlobalStyleProvider>
      <ToastProvider>
        <DesktopSettingsProvider>
          <AppContent
            Component={Component}
            pageProps={pageProps as Record<string, unknown>}
            servicesReady={servicesReady}
          />
        </DesktopSettingsProvider>
      </ToastProvider>
    </GlobalStyleProvider>
  );
}
