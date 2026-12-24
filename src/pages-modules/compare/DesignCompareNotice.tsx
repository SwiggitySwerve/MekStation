/**
 * Non-result states of the design comparison: a stock base waiting for a
 * saved design, no recorded original, load errors and malformed links. Each
 * says what happened in as few words as stay clear; the unit picker beside
 * them is where the player acts.
 */
import Link from 'next/link';

import type {
  DesignComparisonResult,
  StockBasePreview,
  StockBaseRef,
} from '@/pages-modules/compare/designCompareLoader';

import { UNIT_FAMILY_LABELS } from '@/components/compendium/units/units.constants';
import { Card, LoadingState, Notice } from '@/components/ui';

type NeedsBase = Extract<DesignComparisonResult, { status: 'needs-base' }>;
type LoadError = Extract<DesignComparisonResult, { status: 'error' }>;

const NOTICE = 'p-3!';

/** The search input already shows the query, which may be arbitrarily long. */
export function NoStockMatches(): React.ReactElement {
  return (
    <p role="status" className="text-text-theme-secondary mt-1 text-sm">
      No units found
    </p>
  );
}

export interface IStockBaseNoticeProps {
  readonly base: StockBaseRef;
  readonly preview: StockBasePreview | 'loading';
}

/** Names the stock unit a `buildStockCompareHref` link chose, before a design is picked. */
export function StockBaseNotice({
  base,
  preview,
}: IStockBaseNoticeProps): React.ReactElement {
  const family = UNIT_FAMILY_LABELS[base.family ?? 'battlemechs'];
  return (
    <Card
      variant="dark"
      className={NOTICE}
      data-testid="design-compare-stock-base"
    >
      <p className="text-sm break-words">
        <span className="text-text-theme-secondary">Base: </span>
        <span className="text-text-theme-primary font-semibold">
          {preview !== 'loading' && preview.status === 'ready' ? (
            <Link
              prefetch={false}
              href={preview.base.href}
              className="hover:underline"
            >
              {preview.base.label}
            </Link>
          ) : (
            base.id
          )}
        </span>
        <span className="text-text-theme-secondary"> · {family}</span>
      </p>
      {preview === 'loading' && (
        <LoadingState message="Loading stock unit..." />
      )}
      {preview !== 'loading' && preview.status === 'error' && (
        <Notice className="mt-2">{preview.message}</Notice>
      )}
    </Card>
  );
}

export function NeedsBaseNotice({
  result,
}: {
  result: NeedsBase;
}): React.ReactElement {
  return (
    <Card
      variant="dark"
      className={NOTICE}
      data-testid="design-compare-needs-base"
    >
      <h3 className="text-text-theme-primary text-sm font-semibold">
        {result.reason === 'absent'
          ? 'No Original Recorded'
          : 'Original Record Unreadable'}
      </h3>
      <p className="text-text-theme-secondary mt-1 text-sm">
        Pick a base to compare with.
      </p>
    </Card>
  );
}

const ERROR_TITLES: Record<LoadError['kind'], string> = {
  'not-found': 'Not Found',
  'version-missing': 'Version Not Found',
  unsupported: 'Cannot Compare Design',
  failed: 'Could Not Load',
};

export function LoadErrorNotice({
  result,
}: {
  result: LoadError;
}): React.ReactElement {
  return (
    <Notice
      title={`${ERROR_TITLES[result.kind]}: ${result.side === 'design' ? 'Saved Design' : 'Base'}`}
      data-testid="design-compare-error"
    >
      {result.message}
    </Notice>
  );
}

/** The mode tabs above it offer both fresh starts, so this only explains. */
export function InvalidLinkNotice({
  message,
}: {
  message: string;
}): React.ReactElement {
  return (
    <Notice title="Invalid Link" data-testid="design-compare-invalid">
      {message}
    </Notice>
  );
}
