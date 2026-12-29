import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { GamePhase } from '@/types/gameplay';

import type { IDemoStep, IDemoPlayback } from './types';

import { stepKind } from './demoInspectorModel';
import { StepIcon } from './DemoStepIcon';

/** A label describes an actual scripted step, so skipped and repeated
 * windows never depend on the position of a phase in an enum. */
export function demoStage(step: IDemoStep): string {
  switch (step.phase) {
    case GamePhase.Initiative:
      return 'Initiative';
    case GamePhase.Movement:
      return 'Movement';
    case GamePhase.PhysicalAttack:
      return step.melee?.window === 'early' ? 'Early Melee' : 'Melee';
    case GamePhase.WeaponAttack:
      return step.shot
        ? 'Shot Review'
        : step.lock === 'shooting'
          ? 'Lock Shooting'
          : 'Declare Shots';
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
  'text-tactical-text-secondary hover:text-tactical-text-strong focus-visible:ring-tactical-text-strong aria-[current=true]:border-tactical-text-strong aria-[current=true]:text-tactical-text-strong min-h-[44px] py-0! px-[4px]! border-b-2 border-transparent text-sm leading-tight! font-normal focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset flex items-center gap-[4px]';

/** Lock Movement shares the Movement stage, so its button sits right next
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
  const current = locking ? 'Lock Movement' : demoStage(active);
  if (onOpen) {
    return (
      <nav aria-label="Turn Sequence" className="min-w-0">
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={`T${active.turn} ${current}, turn ${active.turn}`}
          title={`Turn ${active.turn} · ${current} · Turn Sequence`}
          onClick={onOpen}
          className="text-tactical-text hover:text-tactical-text-strong flex h-[44px] w-full items-center gap-[4px] px-[4px]! py-0! text-left text-sm leading-tight!"
        >
          <span className="text-tactical-primary shrink-0 font-semibold tabular-nums">
            T{active.turn}
          </span>{' '}
          <span className="min-w-0">{current}</span>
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
      aria-label="Turn Sequence"
      className={
        expanded
          ? 'grid auto-rows-[44px] grid-cols-2 [&>button]:snap-start [&>button]:text-left'
          : 'border-tactical-border flex flex-wrap items-stretch border-b [&>button]:grow [&>button]:justify-center'
      }
    >
      {Array.from(first, ([name, index]) => {
        const empty = name === 'Early Melee' && !earlyAttack;
        return (
          <React.Fragment key={name}>
            <button
              type="button"
              onClick={() => playback.playStep(index)}
              aria-label={'Go to ' + name + (empty ? ', no attacks' : '')}
              title={empty ? name + ' · No attacks' : name}
              aria-current={name === current ? 'true' : undefined}
              className={TAB}
            >
              {name === 'Shot Review' ? (
                <AppIcon name="notebook" size="control" />
              ) : (
                <StepIcon kind={stepKind(steps[index])} size="control" />
              )}
              {name}
              {empty && (
                <span
                  data-empty-window=""
                  aria-hidden="true"
                  className="text-xs"
                >
                  none
                </span>
              )}
            </button>
            {name === 'Movement' && lockIndex >= 0 && (
              <button
                type="button"
                onClick={() => playback.playStep(lockIndex)}
                aria-label="Go to Lock Movement"
                title="Lock Movement"
                aria-current={locking ? 'true' : undefined}
                className={TAB}
              >
                <AppIcon name="lock" size="control" />
                Lock Movement
              </button>
            )}
          </React.Fragment>
        );
      })}
    </nav>
  );
}
