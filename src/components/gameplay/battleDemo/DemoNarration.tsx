/** Text counterpart of the current action, updated at the same boundary as the map.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import React, { useLayoutEffect, useRef } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { GamePhase } from '@/types/gameplay';

import type { IDemoClock, IDemoStep } from './types';

import { DemoAttackFacts, DemoAttackPair } from './DemoAttackPair';
import { DemoHeatTable } from './DemoHeatTable';
import {
  demoActionHeading,
  demoAttack,
  demoReviewLabel,
  demoVolleyResult,
} from './demoInspectorModel';
import { demoStage } from './DemoPhaseRail';
import { demoSideName } from './scenario.script';
import { useDemoResult } from './useDemoPlayback';

export function DemoNarration({
  step,
  clock,
  actionRef,
  onDetails,
  compact = !!onDetails,
}: {
  readonly compact?: boolean;
  readonly onDetails?: React.MouseEventHandler<HTMLButtonElement>;
  readonly step: IDemoStep;
  readonly clock: IDemoClock;
  readonly actionRef?: React.RefObject<HTMLElement | null>;
}): React.ReactElement {
  const resolved = useDemoResult(clock, step);
  const { shot, initiative, review } = step;
  const fallback = useRef<HTMLElement>(null);
  const caption = actionRef ?? fallback;
  useLayoutEffect(() => {
    if (caption.current) caption.current.scrollTop = 0;
  }, [caption, step.id, resolved]);
  const attack = demoAttack(step);
  const heading = attack ? (
    <DemoAttackPair step={step} attack={attack} showLosses={resolved} />
  ) : (
    demoActionHeading(step, resolved)
  );

  const details = onDetails && (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label="Action details"
      onClick={onDetails}
      className="text-tactical-text-secondary hover:bg-tactical-surface-hover float-right grid size-[44px] shrink-0 place-items-center p-0! @max-[310px]:self-center"
    >
      <AppIcon name="info" size="toolbar" />
    </button>
  );
  if (compact) {
    return (
      <section
        ref={caption}
        tabIndex={-1}
        aria-label="Current action"
        className="focus-visible:ring-tactical-primary flex min-w-0 items-center gap-[4px] px-[8px] py-[4px] focus-visible:ring-2 focus-visible:ring-inset @max-[310px]:flex-col @max-[310px]:items-stretch @max-[310px]:pt-[14px]"
      >
        <div
          className="min-w-0 flex-1 [overflow-wrap:anywhere] @max-[310px]:flex-none @max-[310px]:text-center"
          aria-live="polite"
          aria-atomic="true"
        >
          <h2 className="text-tactical-text-strong text-[length:min(1.125rem,5.45cqi)] leading-tight font-semibold @max-[310px]:text-[length:min(1.125rem,6.25cqi)]">
            {heading}
          </h2>
          <div
            className={`text-tactical-text-secondary mt-[2px] flex flex-wrap items-center gap-x-[6px] gap-y-[2px] text-[length:min(.875rem,4.45cqi)] leading-tight tabular-nums @max-[310px]:justify-center @max-[310px]:text-[length:min(.9375rem,5.8cqi)] ${attack ? 'justify-center' : ''}`}
          >
            {attack ? (
              <DemoAttackFacts
                step={step}
                attack={attack}
                resolved={resolved}
              />
            ) : (
              <ActionResult step={step} resolved={resolved} />
            )}
          </div>
        </div>
        {details}
      </section>
    );
  }

  return (
    <section
      ref={caption}
      tabIndex={-1}
      aria-label="Current action"
      aria-live="polite"
      aria-atomic="true"
      className="border-tactical-border bg-tactical-surface focus-visible:ring-tactical-primary h-full overflow-y-auto overscroll-contain border-t px-3 py-1.5 focus-visible:ring-2 focus-visible:ring-inset lg:px-3 lg:py-1"
    >
      {details}
      <div className="text-tactical-text-secondary flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium tabular-nums">
        <span className="text-tactical-primary tracking-wider uppercase">
          Turn {step.turn}
        </span>
        <span>{demoReviewLabel(step, resolved) ?? demoStage(step)}</span>
        {review && (
          <span className="border-tactical-border text-tactical-text-muted rounded border px-1.5">
            Volley already settled
          </span>
        )}
        {initiative && (
          <>
            <span className="text-tactical-allied">
              Allies {initiative.allied.join(' + ')}
            </span>
            <span className="text-tactical-opposing">
              Enemy {initiative.opposing.join(' + ')}
            </span>
          </>
        )}
      </div>
      <h2
        title={shot ? demoActionHeading(step, resolved) : undefined}
        className="text-tactical-text-strong mt-0.5 text-base leading-tight font-semibold"
      >
        {heading}
      </h2>
      {attack ? (
        <div
          title={resolved || !shot ? step.description : undefined}
          className="text-tactical-text-secondary mt-[2px] flex justify-center text-sm leading-tight"
        >
          <DemoAttackFacts step={step} attack={attack} resolved={resolved} />
        </div>
      ) : (
        <p className="text-tactical-text-secondary mt-0.5 max-w-[120ch] text-[0.8125rem] leading-snug min-[800px]:text-sm">
          {step.description}
        </p>
      )}
      {resolved && step.heat && <DemoHeatTable rows={step.heat} />}
    </section>
  );
}

/** Expose only facts available in the current frame. The full lesson is one tap away. */
function ActionResult({
  step,
  resolved,
}: {
  step: IDemoStep;
  resolved: boolean;
}) {
  if (step.initiative)
    return <>{demoSideName(step.initiative.firstMover)} move first</>;
  if (step.move?.heat !== undefined)
    return (
      <>
        <AppIcon
          name="flame"
          size="control"
          className="text-tactical-warning"
        />
        +{step.move.heat}
        <span className="sr-only"> heat</span>
      </>
    );
  if (step.volley && resolved) return <>{demoVolleyResult(step.volley)}</>;
  if (step.phase === GamePhase.Heat && resolved) {
    const hot = step.after.filter(
      (unit) => unit.heat > 0 && !unit.token.isDestroyed,
    );
    return hot.length ? (
      <>
        {hot.length} {hot.length === 1 ? 'unit retains' : 'units retain'} heat
      </>
    ) : (
      <>All units cooled</>
    );
  }
  return null;
}
