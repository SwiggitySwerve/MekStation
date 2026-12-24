/**
 * Unit Comparison Page
 *
 * `/compare` compares stock catalog units side by side; `/compare?design=...`
 * (or `?mode=design`) compares a saved library design with a base. The URL
 * contract lives in `src/pages-modules/compare/designCompareRoute.ts`.
 */
import dynamic from 'next/dynamic';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import { LoadingState, PageLayout, TabPanel, Tabs } from '@/components/ui';
import { InvalidLinkNotice } from '@/pages-modules/compare/DesignCompareNotice';
import { parseCompareRoute } from '@/pages-modules/compare/designCompareRoute';
import { StockCompareView } from '@/pages-modules/compare/StockCompareView';

// Loaded when it is opened: comparing stock units needs no equipment catalog.
const DesignCompareView = dynamic(
  () =>
    import('@/pages-modules/compare/DesignCompareView').then(
      (module) => module.DesignCompareView,
    ),
  { loading: () => <LoadingState message="Loading comparison..." /> },
);

const MODES = [
  { id: 'catalog', label: 'Stock Units' },
  { id: 'design', label: 'Saved Design' },
] as const;

export default function ComparePage(): React.ReactElement {
  const router = useRouter();
  // The static page has no query. A bare /compare can be ready on the first
  // browser render, while a saved link may still be waiting for its query.
  const [queryReady, setQueryReady] = useState(false);
  useEffect(() => {
    setQueryReady(router.isReady);
  }, [router.isReady]);
  const route = queryReady ? parseCompareRoute(router.query) : null;
  const mode = route?.mode === 'catalog' ? 'catalog' : 'design';

  return (
    <PageLayout title="Unit Comparison">
      <div className="space-y-3">
        {route && (
          <>
            <Tabs
              idBase="compare"
              label="Comparison mode"
              tabs={MODES}
              active={mode}
              onChange={(next) =>
                void router.push(
                  next === 'catalog' ? '/compare' : '/compare?mode=design',
                )
              }
              className="flex-wrap"
            />
            <TabPanel idBase="compare" active={mode} className="space-y-3">
              {route.mode === 'catalog' && <StockCompareView />}
              {route.mode === 'invalid' && (
                <InvalidLinkNotice message={route.message} />
              )}
              {route.mode === 'design' && (
                <DesignCompareView
                  design={route.design}
                  base={route.base}
                  onNavigate={(href) => void router.push(href)}
                />
              )}
            </TabPanel>
          </>
        )}
      </div>
    </PageLayout>
  );
}
