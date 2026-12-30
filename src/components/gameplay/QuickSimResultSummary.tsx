/**
 * QuickSimResultSummary — compact one-row variant of the Quick Resolve
 * result, designed for the encounter detail page sidebar.
 *
 * Layout: a small win-probability bar on the left, the "Most Likely
 * Outcome" headline in the middle, and a "View Full Results" link on
 * the right. When no batch has been run yet (no `result` prop), shows
 * the empty-state row with a "Run Batch" CTA.
 *
 * Navigation target is `/gameplay/encounters/[encounterId]/sim` per the
 * spec scenario "Summary navigates to full panel".
 */

import Link from 'next/link';
import React from 'react';

import type { IBatchResult } from '@/types/simulation/QuickResolveResultTypes';

import { Button } from '@/components/ui';
import { buildEncounterQuickSimHref } from '@/lib/encounters/encounterRouteIdentity';

import {
  WinProbabilityBar,
  buildHeadline,
} from './QuickSimResultPanel.summary';

export interface QuickSimResultSummaryProps {
  /** Encounter id used to construct the deep-link URL. */
  encounterId: string;
  /** Full results page, including the route's campaign and mission. */
  fullResultsHref?: string;
  /** Aggregated Monte Carlo result; undefined for the empty state. */
  result?: IBatchResult | null;
  /** CTA handler for the empty state — kicks off `useQuickResolve()` with default runs. */
  onRunBatch?: () => void;
  /** Disables the "Run Batch" CTA in the empty state. */
  runBatchDisabled?: boolean;
  /** Optional className for layout containers. */
  className?: string;
}

/**
 * Compact summary bar. Renders empty-state CTA when `result` is null /
 * undefined / has zero runs.
 */
export function QuickSimResultSummary({
  encounterId,
  fullResultsHref = buildEncounterQuickSimHref(encounterId, {}),
  result,
  onRunBatch,
  runBatchDisabled = false,
  className = '',
}: QuickSimResultSummaryProps): React.ReactElement {
  if (!result || !(result.totalRuns > 0)) {
    return (
      <div
        className={`border-edge-box bg-surface-deep/30 rounded-control flex flex-wrap items-center justify-between gap-3 border border-dashed px-4 py-3 ${className}`}
        data-testid="quick-sim-result-summary-empty"
      >
        <span className="text-text-theme-secondary text-sm">
          No quick resolve data yet
        </span>
        {onRunBatch && (
          <Button
            variant="secondary"
            disabled={runBatchDisabled}
            onClick={onRunBatch}
            data-testid="quick-sim-summary-run-batch-cta"
          >
            Run Batch
          </Button>
        )}
      </div>
    );
  }

  return (
    <div
      className={`border-edge-box bg-surface-deep/30 rounded-control flex flex-wrap items-center gap-3 border px-4 py-3 ${className}`}
      data-testid="quick-sim-result-summary"
    >
      <WinProbabilityBar result={result} compact />
      <span
        className="text-text-theme-primary flex-1 truncate text-sm font-semibold"
        data-testid="quick-sim-summary-headline"
      >
        {buildHeadline(result)}
      </span>
      <Link
        href={fullResultsHref}
        className="text-sm font-normal text-blue-400 hover:text-blue-300"
        data-testid="quick-sim-summary-view-link"
      >
        View Full Results
      </Link>
    </div>
  );
}
