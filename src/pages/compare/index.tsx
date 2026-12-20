/**
 * Unit Comparison Page
 *
 * `/compare` compares stock catalog units side by side; `/compare?design=...`
 * (or `?mode=design`) compares a saved library design with a base. The URL
 * contract lives in `src/pages-modules/compare/designCompareRoute.ts`.
 *
 * @spec openspec/specs/unit-comparison/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';

import { CompareModeSwitch } from '@/components/compare/CompareModeSwitch';
import { InvalidLinkNotice } from '@/components/compare/DesignCompareNotice';
import { parseCompareRoute } from '@/pages-modules/compare/designCompareRoute';
import { DesignCompareView } from '@/pages-modules/compare/DesignCompareView';
import { StockCompareView } from '@/pages-modules/compare/StockCompareView';

export default function ComparePage(): React.ReactElement {
  const router = useRouter();
  // The static page has no query. A bare /compare can be ready on the first
  // browser render, while a saved link may still be waiting for its query.
  const [queryReady, setQueryReady] = useState(false);
  useEffect(() => {
    setQueryReady(router.isReady);
  }, [router.isReady]);
  const route = queryReady ? parseCompareRoute(router.query) : null;

  return (
    <div className="bg-surface-deep min-h-full px-[12px] py-3 sm:p-6">
      <div className="mx-auto max-w-7xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1
            className="text-text-theme-primary text-xl leading-tight font-bold [overflow-wrap:anywhere] sm:text-3xl"
            data-testid="page-title"
          >
            Unit Comparison
          </h1>
          {route && (
            <CompareModeSwitch
              mode={route.mode === 'catalog' ? 'catalog' : 'design'}
              className="w-full"
            />
          )}
        </div>
        {route?.mode === 'catalog' && <StockCompareView />}
        {route?.mode === 'invalid' && (
          <InvalidLinkNotice message={route.message} />
        )}
        {route?.mode === 'design' && (
          <DesignCompareView
            design={route.design}
            base={route.base}
            onNavigate={(href) => void router.push(href)}
          />
        )}
      </div>
    </div>
  );
}
