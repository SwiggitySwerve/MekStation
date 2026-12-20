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

import { CompareModeSwitch } from '@/components/compare/CompareModeSwitch';
import { InvalidLinkNotice } from '@/components/compare/DesignCompareNotice';
import { PageLayout } from '@/components/ui';
import { parseCompareRoute } from '@/pages-modules/compare/designCompareRoute';
import { DesignCompareView } from '@/pages-modules/compare/DesignCompareView';
import {
  MAX_STOCK_COMPARE,
  StockCompareView,
} from '@/pages-modules/compare/StockCompareView';

const TITLE = 'Unit Comparison';

/**
 * Saved-design mode is phone-first: narrow gutters, no subtitle, and the mode
 * switch beside the title instead of below it.
 */
function DesignModeShell({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="bg-surface-deep min-h-full px-[12px] py-3 sm:p-6">
      <div className="mx-auto max-w-7xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1
            className="text-text-theme-primary text-xl leading-tight font-bold [overflow-wrap:anywhere] sm:text-3xl"
            data-testid="page-title"
          >
            {TITLE}
          </h1>
          <CompareModeSwitch mode="design" className="w-full" />
        </div>
        {children}
      </div>
    </div>
  );
}

export default function ComparePage(): React.ReactElement {
  const router = useRouter();
  const route = router.isReady ? parseCompareRoute(router.query) : null;

  if (route !== null && route.mode !== 'catalog') {
    return (
      <DesignModeShell>
        {route.mode === 'invalid' ? (
          <InvalidLinkNotice message={route.message} />
        ) : (
          <DesignCompareView
            design={route.design}
            base={route.base}
            onNavigate={(href) => void router.push(href)}
          />
        )}
      </DesignModeShell>
    );
  }

  return (
    <PageLayout
      title={TITLE}
      subtitle={`Compare up to ${MAX_STOCK_COMPARE} units side-by-side`}
    >
      {route !== null && (
        <>
          <CompareModeSwitch mode="catalog" />
          <StockCompareView />
        </>
      )}
    </PageLayout>
  );
}
