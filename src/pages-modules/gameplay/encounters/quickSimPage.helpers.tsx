/** @spec openspec/specs/encounter-system/spec.md */
import { useEffect, useRef, useState } from 'react';

import type { IBatchResult } from '@/simulation/batchOutcome';
import type { IQuickResolveBattleConfig } from '@/simulation/QuickResolveService';
import type { IEncounter } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IPilot } from '@/types/pilot';

import { QUICK_RESOLVE_RUN_COUNT_OPTIONS } from '@/components/gameplay/quickResolve/QuickResolveLauncher';
import { QuickSimResultPanel } from '@/components/gameplay/QuickSimResultPanel';
import { useToast } from '@/components/shared/Toast';
import { Button, PageLayout } from '@/components/ui';
import { logger } from '@/utils/logger';

import {
  isSameForecastSelection,
  useEncounterForecast,
  type EncounterForecastSelection,
  type IPreparedEncounterForecast,
} from './encounterForecast';
import {
  buildEncounterBreadcrumbs,
  buildEncounterDetailHref,
  type EncounterBreadcrumb,
  type EncounterRouteLinkage,
} from './encounterRouteIdentity';

export const DEFAULT_RUN_COUNT = 100;

type PreparedQuickSimBattle = {
  readonly battle: IQuickResolveBattleConfig | null;
  readonly isPreparing: boolean;
};

/**
 * The Quick Sim trail, leading back to the encounter with the route's
 * campaign and mission, or to the encounter list without an encounter id.
 */
export function buildQuickSimBreadcrumbs(
  encounter: IEncounter | null,
  encounterId: string,
  linkage: EncounterRouteLinkage = {},
): EncounterBreadcrumb[] {
  return buildEncounterBreadcrumbs(encounter?.name ?? 'Encounter', {
    label: 'Quick Sim',
    encounterHref: encounterId
      ? buildEncounterDetailHref(encounterId, linkage)
      : '/gameplay/encounters',
  });
}

export function QuickSimLoadingState(): React.ReactElement {
  return (
    <PageLayout title="Quick Sim" backLink="/gameplay/encounters">
      <div
        className="border-border-theme bg-surface-deep/30 text-text-theme-secondary rounded-lg border p-6 text-sm"
        data-testid="quick-sim-page-loading"
      >
        Loading encounter...
      </div>
    </PageLayout>
  );
}

export function QuickSimNotFoundState(): React.ReactElement {
  return (
    <PageLayout title="Quick Sim" backLink="/gameplay/encounters">
      <div
        className="border-border-theme bg-surface-deep/30 text-text-theme-secondary rounded-lg border p-6 text-sm"
        data-testid="quick-sim-page-not-found"
      >
        Encounter not found.
      </div>
    </PageLayout>
  );
}

export function getQuickSimInitialState({
  encounter,
  encountersLoading,
  isInitialized,
}: {
  readonly encounter: IEncounter | null;
  readonly encountersLoading: boolean;
  readonly isInitialized: boolean;
}): React.ReactElement | null {
  if (!isInitialized || encountersLoading) {
    return <QuickSimLoadingState />;
  }

  if (!encounter) {
    return <QuickSimNotFoundState />;
  }

  return null;
}

export function QuickSimControls({
  battle,
  hasDispatched,
  isPreparing,
  isRunning,
  runCount,
  onRunCountChange,
  onStart,
}: {
  readonly battle: IQuickResolveBattleConfig | null;
  readonly hasDispatched: boolean;
  readonly isPreparing: boolean;
  readonly isRunning: boolean;
  readonly runCount: number;
  readonly onRunCountChange: (runCount: number) => void;
  readonly onStart: () => void;
}): React.ReactElement {
  return (
    <section
      className="border-border-theme bg-surface-deep/40 mb-6 flex flex-wrap items-end justify-between gap-3 rounded-lg border p-4"
      aria-labelledby="qsim-controls-heading"
    >
      <fieldset
        className="flex flex-col gap-2"
        disabled={isRunning || isPreparing || !battle}
      >
        <legend
          id="qsim-controls-heading"
          className="text-text-theme-secondary text-sm font-semibold"
        >
          Batch size
        </legend>
        <div className="flex gap-2" data-testid="quick-sim-run-size-picker">
          {QUICK_RESOLVE_RUN_COUNT_OPTIONS.map((count) => (
            <button
              key={count}
              type="button"
              onClick={() => onRunCountChange(count)}
              className={
                runCount === count
                  ? 'rounded-md border border-blue-500 bg-blue-600/30 px-4 py-2 text-sm font-medium text-white'
                  : 'border-border-theme bg-surface-base text-text-theme-secondary hover:bg-surface-raised rounded-md border px-4 py-2 text-sm font-medium'
              }
              data-testid={`quick-sim-runs-${count}`}
            >
              {count}
            </button>
          ))}
        </div>
      </fieldset>

      <Button
        variant="primary"
        disabled={isRunning || isPreparing || !battle}
        onClick={onStart}
        data-testid="quick-sim-start-btn"
      >
        {getStartButtonLabel({
          hasDispatched,
          isPreparing,
          isRunning,
          runCount,
        })}
      </Button>
    </section>
  );
}

function getStartButtonLabel({
  hasDispatched,
  isPreparing,
  isRunning,
  runCount,
}: {
  readonly hasDispatched: boolean;
  readonly isPreparing: boolean;
  readonly isRunning: boolean;
  readonly runCount: number;
}): string {
  if (isPreparing) return 'Preparing...';
  if (isRunning) return 'Running...';
  return hasDispatched ? 'Run Again' : `Start ${runCount} simulations`;
}

export function QuickSimProgress({
  runsCompleted,
  totalRuns,
  onCancel,
}: {
  readonly runsCompleted: number;
  readonly totalRuns: number;
  readonly onCancel: () => void;
}): React.ReactElement {
  const progressPct =
    totalRuns > 0 ? Math.round((runsCompleted / totalRuns) * 100) : 0;

  return (
    <section
      className="border-border-theme bg-surface-deep/40 mb-6 flex flex-col gap-2 rounded-lg border p-4"
      data-testid="quick-sim-progress-surface"
    >
      <div className="text-text-theme-secondary flex items-center justify-between text-sm">
        <span>
          {runsCompleted} / {totalRuns} runs
        </span>
        <span>{progressPct}%</span>
      </div>
      <div
        role="progressbar"
        aria-valuenow={runsCompleted}
        aria-valuemin={0}
        aria-valuemax={totalRuns}
        aria-label="Quick Sim batch progress"
        className="bg-surface-base h-2 overflow-hidden rounded-full"
        data-testid="quick-sim-progress-bar"
      >
        <div
          className="h-full bg-blue-500 transition-all"
          style={{ width: `${progressPct}%` }}
        />
      </div>
      <div className="flex justify-end">
        <Button
          variant="secondary"
          onClick={onCancel}
          data-testid="quick-sim-cancel-btn"
        >
          Cancel
        </Button>
      </div>
    </section>
  );
}

export function QuickSimError({
  error,
}: {
  readonly error: string;
}): React.ReactElement {
  return (
    <div
      className="mb-6 rounded-md border border-red-600/30 bg-red-900/20 p-3 text-sm text-red-400"
      data-testid="quick-sim-error"
      role="alert"
    >
      {error}
    </div>
  );
}

export function QuickSimResult({
  battle,
  displayResult,
  showPartialBanner,
  onRerun,
}: {
  readonly battle: IQuickResolveBattleConfig | null;
  readonly displayResult: IBatchResult;
  readonly showPartialBanner: boolean;
  readonly onRerun: () => void;
}): React.ReactElement {
  return (
    <QuickSimResultPanel
      result={displayResult}
      unitMeta={battle?.gameUnits}
      partial={showPartialBanner}
      onRerun={onRerun}
    />
  );
}

export function QuickSimPreDispatch(): React.ReactElement {
  return (
    <div
      className="border-border-theme bg-surface-deep/20 text-text-theme-secondary rounded-lg border border-dashed p-8 text-center text-sm"
      data-testid="quick-sim-pre-dispatch"
    >
      Choose a batch size and press Start to estimate outcome probabilities.
    </div>
  );
}

/**
 * Prepares the page's forecast from the same owners as the pre-battle
 * launch, once the encounter's battle rules are settled. A change to
 * anything the forecast was built from prepares it again; a refusal is
 * reported once per selection and leaves no battle to run.
 */
export function usePreparedQuickSimBattle({
  encounter,
  isInitialized,
  opponentForce,
  pilots,
  playerForce,
  routeCampaignId,
  routeMissionId,
  showToast,
}: {
  /**
   * Kept for compatibility and ignored: the page never runs a battle that
   * was not prepared from this encounter.
   */
  readonly battle?: IQuickResolveBattleConfig | null;
  /** Required for a forecast; without it the page has nothing to run. */
  readonly encounter?: IEncounter | null;
  readonly isInitialized: boolean;
  readonly opponentForce: IForce | undefined;
  readonly pilots: readonly IPilot[];
  readonly playerForce: IForce | undefined;
  readonly routeCampaignId?: string | null;
  readonly routeMissionId?: string | null;
  readonly showToast: ReturnType<typeof useToast>['showToast'];
}): PreparedQuickSimBattle {
  const [prepared, setPrepared] = useState<IPreparedEncounterForecast | null>(
    null,
  );
  const [isPreparing, setIsPreparing] = useState(false);
  const attempted = useRef<EncounterForecastSelection | null>(null);
  const { selection, prepare, settled } = useEncounterForecast({
    encounter,
    playerForce,
    opponentForce,
    pilots,
    routeCampaignId,
    routeMissionId,
  });
  const isCurrent =
    prepared !== null && isSameForecastSelection(prepared.selection, selection);

  useEffect(() => {
    if (!isInitialized || !settled || !encounter) return;
    if (!playerForce || !opponentForce) return;
    if (isSameForecastSelection(attempted.current, selection)) return;
    attempted.current = selection;
    let cancelled = false;
    let done = false;
    setPrepared(null);
    setIsPreparing(true);
    void prepare()
      .then(
        (next) => {
          if (!cancelled) setPrepared(next);
        },
        (err: unknown) => {
          if (cancelled) return;
          logger.error('Quick Sim setup failed:', err);
          showToast({
            message:
              err instanceof Error
                ? err.message
                : 'Failed to prepare Quick Sim',
            variant: 'error',
          });
        },
      )
      .finally(() => {
        done = true;
        if (!cancelled) setIsPreparing(false);
      });

    return () => {
      cancelled = true;
      if (done) return;
      attempted.current = null;
      setIsPreparing(false);
    };
  }, [
    encounter,
    isInitialized,
    opponentForce,
    playerForce,
    prepare,
    selection,
    settled,
    showToast,
  ]);

  return { battle: isCurrent ? prepared.battle : null, isPreparing };
}

export function useQuickSimCancellationTracking({
  error,
  hasDispatched,
  isRunning,
  result,
  runsCompleted,
  setWasCancelled,
}: {
  readonly error: string | null;
  readonly hasDispatched: boolean;
  readonly isRunning: boolean;
  readonly result: IBatchResult | null;
  readonly runsCompleted: number;
  readonly setWasCancelled: (wasCancelled: boolean) => void;
}): void {
  useEffect(() => {
    if (!isRunning && hasDispatched && !result && runsCompleted > 0 && !error) {
      setWasCancelled(true);
    }
  }, [isRunning, hasDispatched, result, runsCompleted, error, setWasCancelled]);
}
