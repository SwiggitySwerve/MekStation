// @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
// @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { GamePhase } from '@/types/gameplay';

import type { IDemoStep, IDemoPlayback } from './types';

/** A label describes an actual scripted step, so skipped and repeated
 * windows never depend on the position of a phase in an enum. */
export function demoStage(step: IDemoStep): string {
  switch (step.phase) {
    case GamePhase.Initiative:
      return 'Initiative';
    case GamePhase.Movement:
      return 'Movement';
    case GamePhase.PhysicalAttack:
      return step.melee?.window === 'early' ? 'Early melee' : 'Melee';
    case GamePhase.WeaponAttack:
      return step.shot
        ? 'Shot review'
        : step.lock === 'shooting'
          ? 'Lock shooting'
          : 'Declare shots';
    case GamePhase.Heat:
      return 'Heat';
    case GamePhase.End:
      return 'Result';
  }
}

interface IPhaseRailProps {
  readonly steps: readonly IDemoStep[];
  readonly playback: IDemoPlayback;
  /** Compact trigger and expanded sheet share the desktop rail's stage order. */
  readonly onOpen?: React.MouseEventHandler<HTMLButtonElement>;
  readonly expanded?: boolean;
}
const TAB =
  'text-tactical-text-muted hover:bg-tactical-surface-hover focus-visible:ring-tactical-primary aria-[current=true]:border-tactical-primary aria-[current=true]:text-tactical-primary aria-[current=true]:bg-tactical-primary/10 min-h-8 pointer-coarse:min-h-11 py-0! px-2! border-b-2 border-transparent text-[0.8125rem]! leading-tight! font-medium focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset';

/** Lock movement shares the Movement stage, so its button sits right next
 * to the movement actions. Tag an empty early window in place. */
export function DemoPhaseRail({
  steps,
  playback,
  onOpen,
  expanded,
}: IPhaseRailProps): React.ReactElement {
  const active = steps[playback.index];
  const first = new Map<string, number>();
  let lockIndex = -1;
  let earlyAttack = false;
  steps.forEach((step, i) => {
    if (step.turn !== active.turn) return;
    const stage = demoStage(step);
    if (!first.has(stage)) first.set(stage, i);
    if (step.lock === 'movement' && lockIndex < 0) lockIndex = i;
    if (step.melee?.window === 'early' && step.melee.attack) earlyAttack = true;
  });
  const locking = active.lock === 'movement';
  const current = locking ? 'Lock movement' : demoStage(active);
  if (onOpen) {
    return (
      <nav aria-label="Turn sequence" className="min-w-0">
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={`Turn ${active.turn} ${current}`}
          onClick={onOpen}
          className="text-tactical-text hover:bg-tactical-surface-hover flex min-h-[44px] w-full items-center gap-[6px] px-[8px]! py-0! text-left text-[length:var(--step-text)]! leading-tight!"
        >
          <span className="text-tactical-primary shrink-0 font-semibold tabular-nums">
            T{active.turn}
          </span>
          <span className="min-w-0 [overflow-wrap:anywhere]">{current}</span>
          <AppIcon
            name="chevron-down"
            size="control"
            className="text-tactical-text-secondary shrink-0"
          />
        </button>
      </nav>
    );
  }
  return (
    <nav
      aria-label="Turn sequence"
      className={
        expanded
          ? 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-1 p-1 [&>button]:min-h-11'
          : 'border-tactical-border bg-tactical-surface flex flex-wrap items-stretch border-b'
      }
    >
      {Array.from(first, ([name, index]) => {
        const empty = name === 'Early melee' && !earlyAttack;
        return (
          <React.Fragment key={name}>
            <button
              type="button"
              onClick={() => playback.playStep(index)}
              aria-label={'Go to ' + name + (empty ? ', no attacks' : '')}
              aria-current={name === current ? 'true' : undefined}
              className={TAB + ' grow'}
            >
              {name === 'Lock shooting' && (
                <AppIcon name="lock" size="inline" className="mr-1 inline" />
              )}
              {name}
              {empty && (
                <span
                  data-empty-window=""
                  aria-hidden="true"
                  className="ml-1 text-[10px] tracking-wide uppercase opacity-70"
                >
                  none
                </span>
              )}
            </button>
            {name === 'Movement' && lockIndex >= 0 && (
              <button
                type="button"
                onClick={() => playback.playStep(lockIndex)}
                aria-label="Go to Lock movement"
                title="Lock movement"
                aria-current={locking ? 'true' : undefined}
                className={
                  TAB + ' flex shrink-0 items-center justify-center gap-1'
                }
              >
                <AppIcon name="lock" size="inline" />
                Lock movement
              </button>
            )}
          </React.Fragment>
        );
      })}
    </nav>
  );
}
