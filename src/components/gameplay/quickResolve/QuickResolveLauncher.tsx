/**
 * QuickResolveLauncher — modal child component for the encounter
 * detail page's "Quick Resolve" button.
 *
 * Owns the run-size picker, the dispatch / cancel / reset interactions,
 * and renders progress + a tiny inline result summary. Sub-Branch B
 * supplies a richer result-display surface; this component forwards
 * the aggregated `IBatchResult` up via `onComplete` so the parent can
 * route the user to that surface.
 *
 * @spec openspec/specs/simulation-system/spec.md § 6
 */

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

import type { IQuickResolveBattleConfig } from '@/simulation/QuickResolveService';
import type { IBatchResult } from '@/types/simulation/QuickResolveResultTypes';

import { QuickSimResultPanel } from '@/components/gameplay/QuickSimResultPanel';
import { Button } from '@/components/ui';
import { DialogTemplate } from '@/components/ui/DialogTemplate';
import { useQuickResolve } from '@/hooks/useQuickResolve';
import { buildEncounterQuickSimHref } from '@/pages-modules/gameplay/encounters/encounterRouteIdentity';

export interface IQuickResolveLauncherProps {
  readonly battle: IQuickResolveBattleConfig;
  readonly encounterId: string;
  /** Full Quick Sim page, including the route's campaign and mission. */
  readonly fullPageHref?: string;
  readonly runCount: number;
  readonly onRunCountChange: (next: number) => void;
  readonly onClose: () => void;
  readonly onComplete: (result: IBatchResult) => void;
}

/** Spec § 6.2: 25 / 100 (default) / 500 batch-size choices. */
export const QUICK_RESOLVE_RUN_COUNT_OPTIONS = [25, 100, 500] as const;

/**
 * Run-size picker modal that dispatches `useQuickResolve` and shows
 * progress. Mounted only when the user has chosen to Quick Resolve so
 * the hook never holds onto a stale battle config across encounters.
 */
export function QuickResolveLauncher({
  battle,
  encounterId,
  fullPageHref = buildEncounterQuickSimHref(encounterId, {}),
  runCount,
  onRunCountChange,
  onClose,
  onComplete,
}: IQuickResolveLauncherProps): React.ReactElement {
  // Single hook instance: dispatching, progress, AND result observation
  // share the same state slice. Forwarding the result on completion
  // happens in the effect below.
  const {
    mutate,
    cancel,
    reset,
    isRunning,
    runsCompleted,
    totalRuns,
    result,
    error,
  } = useQuickResolve(battle);
  const [hasDispatched, setHasDispatched] = useState(false);

  const handleRun = useCallback(async () => {
    setHasDispatched(true);
    await mutate({ runs: runCount });
  }, [mutate, runCount]);

  // Forward the aggregated result up exactly once when the batch
  // settles successfully. Sub-Branch B will replace `onComplete` with
  // a navigation/render hook to the result-display surface.
  useEffect(() => {
    if (!isRunning && hasDispatched && result) {
      onComplete(result);
    }
  }, [isRunning, hasDispatched, result, onComplete]);

  const progressPct =
    totalRuns > 0 ? Math.round((runsCompleted / totalRuns) * 100) : 0;

  return (
    <DialogTemplate
      isOpen
      onClose={onClose}
      title="Quick Resolve"
      subtitle={`Estimate outcome probabilities for encounter ${encounterId.slice(0, 8)}`}
      preventClose={isRunning}
      footer={
        <div className="flex items-center justify-end gap-3">
          {isRunning ? (
            <Button
              variant="secondary"
              onClick={() => cancel()}
              data-testid="quick-resolve-cancel-btn"
            >
              Cancel
            </Button>
          ) : (
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  reset();
                  onClose();
                }}
              >
                Close
              </Button>
              <Button
                variant="primary"
                disabled={isRunning}
                onClick={() => void handleRun()}
                data-testid="quick-resolve-run-btn"
              >
                {hasDispatched ? 'Run Again' : `Run ${runCount} simulations`}
              </Button>
            </>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-2">
          <legend className="text-text-theme-secondary text-sm font-semibold">
            Batch size
          </legend>
          <div className="flex gap-2">
            {QUICK_RESOLVE_RUN_COUNT_OPTIONS.map((count) => (
              <button
                key={count}
                type="button"
                onClick={() => onRunCountChange(count)}
                disabled={isRunning}
                className={
                  runCount === count
                    ? 'rounded-md border border-blue-500 bg-blue-600/30 px-4 py-2 text-sm font-medium text-white'
                    : 'border-border-theme bg-surface-base text-text-theme-secondary hover:bg-surface-raised rounded-md border px-4 py-2 text-sm font-medium'
                }
                data-testid={`quick-resolve-runs-${count}`}
              >
                {count}
              </button>
            ))}
          </div>
        </fieldset>

        {isRunning && (
          <div
            className="flex flex-col gap-2"
            data-testid="quick-resolve-progress"
          >
            <div className="text-text-theme-secondary flex justify-between text-sm">
              <span>
                {runsCompleted} / {totalRuns} runs
              </span>
              <span>{progressPct}%</span>
            </div>
            <div className="bg-surface-base h-2 overflow-hidden rounded-full">
              <div
                className="h-full bg-blue-500 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-md border border-red-600/30 bg-red-900/20 p-3 text-sm text-red-400">
            {error}
          </div>
        )}

        {!isRunning && result && (
          <div
            className="flex flex-col gap-3"
            data-testid="quick-resolve-summary"
          >
            <QuickSimResultPanel result={result} unitMeta={battle.gameUnits} />
            <div className="flex justify-end">
              <Link
                href={fullPageHref}
                className="text-sm font-medium text-blue-400 hover:text-blue-300"
                data-testid="quick-resolve-view-full-link"
              >
                Open full Quick Sim page
              </Link>
            </div>
          </div>
        )}
      </div>
    </DialogTemplate>
  );
}
