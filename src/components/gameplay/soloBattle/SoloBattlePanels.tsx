/**
 * Read-only panels and the two confirmed battle-level proposals
 * (concede and finish with AI) for the solo battle board.
 */
import React, { useEffect, useId, useRef, useState } from 'react';

import type { IGameSession, IUnitGameState } from '@/types/gameplay';
import type { IMovementCapability } from '@/types/gameplay/HexGridInterfaces';

import { Button } from '@/components/ui/Button';
import { HEX6_LABELS } from '@/lib/battle-session/facingRules';
import { GamePhase, GameSide } from '@/types/gameplay';
import { sumLocationValues } from '@/types/gameplay/CombatLocationHelpers';
import { plural } from '@/utils/formatting/plural';
import { holdStatusLines } from '@/utils/gameplay/battlearmor/swarm';
import { tracksHeat } from '@/utils/gameplay/damage/plasmaCannon';
import { unitSystemStatus } from '@/utils/gameplay/unitOrders';

import type { SoloActivationOwner } from './soloBattleBoard.model';

import { InlineOrderConfirmation } from '../compactBattle/InlineOrderConfirmation';
import { getPhaseDisplayName } from '../EventLogDisplay.helpers';
import { pilotOrCrewState } from '../recordSheetLiveFacts';
import { panelClass, remainingStructure } from '../soloUnitDisplay';
import { shownBattleGoal } from '../turnSequence/shownBattleGoal';
import { turnInstruction, turnStage } from '../turnSequence/turnPresentation';

export { panelClass } from '../soloUnitDisplay';
const headingClass = 'text-text-theme-primary text-sm font-semibold';

const OWNER_TONE: Record<SoloActivationOwner, string> = {
  player: 'border-emerald-500/60 bg-emerald-500/10',
  opponent: 'border-rose-500/60 bg-rose-500/10',
  none: 'border-border-theme bg-surface-raised',
};

export function BattleStatus({
  session,
  owner,
  activeName,
}: {
  readonly session: IGameSession;
  readonly owner: SoloActivationOwner;
  readonly activeName: string | null;
}): React.ReactElement {
  const { turn, phase } = session.currentState;
  const goal = shownBattleGoal(
    session.currentState,
    session.config.turnLimit,
    GameSide.Player,
  );
  return (
    <div className={`rounded-xl border p-4 ${OWNER_TONE[owner]}`}>
      <h2 className="text-text-theme-primary text-lg font-semibold">
        Turn {turn} ·{' '}
        {session.currentState.sequencedTurns
          ? turnStage(session.currentState)
          : getPhaseDisplayName(phase)}
      </h2>
      <p
        className="text-text-theme-secondary mt-1 text-sm"
        data-testid="battle-goal"
      >
        <strong className="text-text-theme-primary">{goal.label}.</strong>{' '}
        {goal.standing && (
          <span data-testid="battle-standing">{goal.standing}. </span>
        )}
        {goal.detail}
      </p>
      <p
        className="text-text-theme-secondary mt-1 text-sm"
        aria-live="polite"
        aria-atomic="true"
      >
        {owner === 'player' && (
          <>
            Your activation:{' '}
            <strong className="text-text-theme-primary">{activeName}</strong>
          </>
        )}
        {owner === 'opponent' && (
          <>
            Enemy activation:{' '}
            <strong className="text-text-theme-primary">{activeName}</strong>
          </>
        )}
        {owner === 'none' &&
          (!session.currentState.sequencedTurns
            ? 'No activation pending'
            : session.currentState.phase !== GamePhase.Initiative &&
              'All activations complete')}
        {session.currentState.sequencedTurns && (
          <span className="block">
            {turnInstruction(session.currentState, GameSide.Player)}
          </span>
        )}
      </p>
    </div>
  );
}

export function advanceDetail(phase: GamePhase): string {
  switch (phase) {
    case GamePhase.Initiative:
      return 'Roll initiative and begin the movement phase.';
    case GamePhase.Heat:
      return 'Resolve heat for every unit.';
    case GamePhase.End:
      return 'Finish the turn and start the next one.';
    default:
      return 'Every unit has acted this phase.';
  }
}

function conditionFlags(unit: IUnitGameState): string[] {
  return [
    unit.destroyed && 'Destroyed',
    unit.prone && 'Prone',
    unit.shutdown && 'Shut down',
    !unit.pilotConscious && `${unit.crewType ? 'Crew' : 'Pilot'} unconscious`,
    unit.isWithdrawing && 'Withdrawing',
    ...unitSystemStatus(unit),
  ].filter((flag): flag is string => typeof flag === 'string');
}

export function UnitRoster({
  session,
  names,
  playerIds,
  inspectedUnitId,
  activeUnitId,
  onInspect,
}: {
  readonly session: IGameSession;
  /** Display names from the shared solo presentation, by unit id. */
  readonly names: Readonly<Record<string, string>>;
  readonly playerIds: ReadonlySet<string>;
  readonly inspectedUnitId: string | null;
  readonly activeUnitId: string | null;
  readonly onInspect: (unitId: string) => void;
}): React.ReactElement {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={panelClass}>
      <h3 id={headingId} className={headingClass}>
        Units
      </h3>
      <ul className="mt-2 flex flex-wrap gap-2">
        {session.units.map((unit) => {
          const mine = playerIds.has(unit.id);
          const state = session.currentState.units[unit.id];
          const name = names[unit.id] ?? unit.name;
          return (
            <li key={unit.id}>
              <button
                type="button"
                aria-label={`Inspect ${name}`}
                aria-pressed={inspectedUnitId === unit.id}
                onClick={() => onInspect(unit.id)}
                className={`focus-visible:ring-text-theme-primary flex min-h-[44px] items-center gap-2 rounded-lg border px-3 text-sm focus-visible:ring-2 focus-visible:outline-none ${
                  inspectedUnitId === unit.id
                    ? 'border-accent bg-surface-raised text-text-theme-primary'
                    : 'border-border-theme text-text-theme-secondary hover:bg-surface-raised'
                } ${state?.destroyed ? 'line-through opacity-70' : ''}`}
              >
                <span
                  aria-hidden="true"
                  className={`h-2.5 w-2.5 rounded-full ${mine ? 'bg-emerald-500' : 'bg-rose-500'}`}
                />
                {name}
                {activeUnitId === unit.id && (
                  <span className="text-text-theme-muted text-xs">Active</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function UnitInspector({
  session,
  names,
  unitId,
  mine,
  movement,
}: {
  readonly session: IGameSession;
  readonly names: Readonly<Record<string, string>>;
  readonly unitId: string;
  readonly mine: boolean;
  readonly movement: IMovementCapability | undefined;
}): React.ReactElement | null {
  const unit = session.currentState.units[unitId];
  const info = session.units.find((candidate) => candidate.id === unitId);
  if (!unit || !info) return null;
  const flags = [
    ...conditionFlags(unit),
    ...holdStatusLines(unit, session.units),
  ];
  const people = pilotOrCrewState(unit);
  const rows: (readonly [string, string])[] = [
    ['Side', mine ? 'Your force' : 'Enemy'],
    [
      'Position',
      `${unit.position.q}, ${unit.position.r} · ${HEX6_LABELS[unit.facing]}`,
    ],
    ['Armor', String(sumLocationValues(unit.armor))],
    ['Structure', String(remainingStructure(unit, info))],
    ...(tracksHeat(unit) ? [['Heat', String(unit.heat)] as const] : []),
    ...(people
      ? [
          people.kind === 'crew'
            ? (['Crew', people.text] as const)
            : (['Pilot Wounds', String(people.wounds)] as const),
        ]
      : []),
    [
      'Moved',
      `${unit.movementThisTurn} · ${plural(unit.hexesMovedThisTurn, 'hex', 'hexes')}`,
    ],
  ];
  if (mine && movement)
    rows.push([
      'MP',
      `${movement.walkMP} / ${movement.runMP} / ${movement.jumpMP}`,
    ]);
  return (
    <section aria-labelledby={`${unitId}-inspector`} className={panelClass}>
      <h3 id={`${unitId}-inspector`} className={headingClass}>
        {names[unitId] ?? info.name}
      </h3>
      {flags.length > 0 && (
        <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
          {flags.join(' · ')}
        </p>
      )}
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {rows.map(([label, value]) => (
          <React.Fragment key={label}>
            <dt className="text-text-theme-secondary">{label}</dt>
            <dd className="text-text-theme-primary tabular-nums">{value}</dd>
          </React.Fragment>
        ))}
      </dl>
    </section>
  );
}

type PendingConfirm = 'concede' | 'simulate' | null;

export function BattleMenu({
  busy,
  onConcede,
  onSimulate,
}: {
  readonly busy: boolean;
  readonly onConcede: () => void;
  readonly onSimulate: () => void;
}): React.ReactElement {
  const [pending, setPending] = useState<PendingConfirm>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const reviewId = useId();
  const close = () => {
    setPending(null);
    trigger.current = null;
  };
  useEffect(() => {
    if (busy) close();
  }, [busy]);
  const cancel = () => {
    const restore = trigger.current;
    close();
    restore?.focus();
  };
  const choose = (
    choice: NonNullable<PendingConfirm>,
    button: HTMLButtonElement,
  ) => {
    trigger.current = button;
    setPending(choice);
  };
  const confirm = () => {
    if (busy || !trigger.current) return;
    const chosen = pending;
    close();
    if (chosen === 'concede') onConcede();
    if (chosen === 'simulate') onSimulate();
  };
  const concede = pending === 'concede';
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="secondary"
        size="sm"
        disabled={busy}
        aria-expanded={pending === 'simulate'}
        aria-controls={pending === 'simulate' ? reviewId : undefined}
        onClick={(event) => choose('simulate', event.currentTarget)}
      >
        Finish with AI
      </Button>
      <Button
        variant="ghost"
        size="sm"
        disabled={busy}
        aria-expanded={concede}
        aria-controls={concede ? reviewId : undefined}
        onClick={(event) => choose('concede', event.currentTarget)}
        className="text-red-600 dark:text-red-400"
      >
        Concede Battle
      </Button>
      {pending && !busy && (
        <InlineOrderConfirmation
          id={reviewId}
          title={concede ? 'Concede Battle?' : 'Finish with AI?'}
          confirmLabel={concede ? 'Confirm Concede' : 'Confirm Finish with AI'}
          onCancel={cancel}
          onDismiss={close}
          onConfirm={confirm}
        >
          {concede
            ? 'The battle ends with your side conceding. This cannot be undone.'
            : 'The AI will play every remaining activation, including yours. You cannot take control back in this battle.'}
        </InlineOrderConfirmation>
      )}
    </div>
  );
}
