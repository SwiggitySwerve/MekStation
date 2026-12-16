/**
 * Read-only panels and the two confirmed battle-level proposals
 * (concede and finish with AI) for the solo battle board.
 */
import React, { useId, useState } from 'react';

import type { IGameSession, IUnitGameState } from '@/types/gameplay';
import type { IMovementCapability } from '@/types/gameplay/HexGridInterfaces';

import { Button } from '@/components/ui/Button';
import { DialogTemplate } from '@/components/ui/DialogTemplate';
import { HEX6_LABELS } from '@/lib/gameplay/facingRules';
import { GamePhase } from '@/types/gameplay';
import { sumLocationValues } from '@/types/gameplay/CombatLocationHelpers';
import { plural } from '@/utils/formatting/plural';

import { getPhaseDisplayName } from '../EventLogDisplay.helpers';
import { panelClass, remainingStructure } from '../soloUnitDisplay';
import {
  type ICombatFeedEntry,
  type SoloActivationOwner,
} from './soloBattleBoard.model';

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
  return (
    <div className={`rounded-xl border p-4 ${OWNER_TONE[owner]}`}>
      <h2 className="text-text-theme-primary text-lg font-semibold">
        Turn {turn} · {getPhaseDisplayName(phase)}
      </h2>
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
        {owner === 'none' && 'No activation pending'}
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
    !unit.pilotConscious && 'Pilot unconscious',
    unit.isWithdrawing && 'Withdrawing',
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
  const flags = conditionFlags(unit);
  const rows: [string, string][] = [
    ['Side', mine ? 'Your force' : 'Enemy'],
    [
      'Position',
      `${unit.position.q}, ${unit.position.r} · ${HEX6_LABELS[unit.facing]}`,
    ],
    ['Armor', String(sumLocationValues(unit.armor))],
    ['Structure', String(remainingStructure(unit, info))],
    ['Heat', String(unit.heat)],
    ['Pilot Wounds', String(unit.pilotWounds)],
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

export function RecentCombat({
  entries,
}: {
  readonly entries: readonly ICombatFeedEntry[];
}): React.ReactElement {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={panelClass}>
      <h3 id={headingId} className={headingClass}>
        Recent Combat
      </h3>
      {entries.length === 0 ? (
        <p className="text-text-theme-secondary mt-2 text-sm">No combat yet.</p>
      ) : (
        <ol className="mt-2 flex flex-col gap-1.5 text-sm">
          {entries.map((entry) => (
            <li key={entry.id} className="text-text-theme-secondary">
              <span className="text-text-theme-muted text-xs tabular-nums">
                T{entry.turn}
              </span>{' '}
              {entry.actor && (
                <span className="text-text-theme-primary font-medium">
                  {entry.actor}
                  {entry.actorLeads ? '' : ':'}
                </span>
              )}
              {entry.actor && ' '}
              {entry.text}
            </li>
          ))}
        </ol>
      )}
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
  const close = () => setPending(null);
  const confirm = () => {
    const chosen = pending;
    setPending(null);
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
        onClick={() => setPending('simulate')}
      >
        Finish with AI
      </Button>
      <Button
        variant="ghost"
        size="sm"
        disabled={busy}
        onClick={() => setPending('concede')}
        className="text-red-600 dark:text-red-400"
      >
        Concede Battle
      </Button>
      <DialogTemplate
        isOpen={pending !== null}
        onClose={close}
        title={concede ? 'Concede Battle?' : 'Finish with AI?'}
        subtitle={
          concede
            ? 'The battle ends with your side conceding.'
            : 'Every remaining activation, yours included, is played automatically.'
        }
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={close}>
              Cancel
            </Button>
            <Button
              variant={concede ? 'danger' : 'primary'}
              size="sm"
              disabled={busy}
              onClick={confirm}
            >
              {concede ? 'Confirm Concede' : 'Confirm Finish with AI'}
            </Button>
          </>
        }
      >
        <p className="text-text-theme-secondary text-sm">
          {concede
            ? 'Conceding cannot be undone.'
            : 'You will not be able to take control back in this battle.'}
        </p>
      </DialogTemplate>
    </div>
  );
}
