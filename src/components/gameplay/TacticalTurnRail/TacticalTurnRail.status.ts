/**
 * TacticalTurnRail status derivation — which compact state a rail token
 * shows and the text that names it.
 *
 * The live queue decides when a phase can end. Both the list and count
 * keep an unseen exit pending until a public lock proves the unit acted.
 *
 * V211-03: only units that cannot act this phase are skipped (shut down,
 * ejected, or unconscious pilot, the engine's `isPhaseActivationEligible` gate). A
 * prone unit still owes its activation (it may attempt to stand), so it
 * stays active/upcoming and its label flags the posture as the prompt.
 */

import { GamePhase, LockState } from '@/types/gameplay/GameSessionCoreTypes';

import type {
  IPhaseQueueProjection,
  IRailUnit,
  TacticalTurnRailProps,
  UnitRailStatus,
} from './TacticalTurnRail.types';

/**
 * Token text for a unit that has finished its activation, per phase. Only
 * phases with per-unit activations have an entry; in every other phase live
 * units show the neutral `standby` state.
 */
const PHASE_DONE_LABEL: Partial<Record<GamePhase, string>> = {
  [GamePhase.Movement]: 'Moved',
  [GamePhase.WeaponAttack]: 'Done',
  [GamePhase.PhysicalAttack]: 'Done',
};

const STATUS_LABEL: Record<Exclude<UnitRailStatus, 'completed'>, string> = {
  active: 'Active',
  upcoming: 'Pending',
  standby: 'Standby',
  skipped: 'Skipped',
  destroyed: 'Eliminated',
  withdrawn: 'Withdrawn',
  captured: 'Captured',
};

type QueueView = Pick<
  IPhaseQueueProjection,
  'phase' | 'activeUnitId' | 'unresolvedUnits'
>;

/** Activation progress read from the queue; null outside activation phases. */
function queueStatus(
  unitId: string,
  queue: QueueView,
): Extract<UnitRailStatus, 'active' | 'upcoming'> | 'not-pending' | null {
  if (PHASE_DONE_LABEL[queue.phase] === undefined) return null;
  if (unitId === queue.activeUnitId) return 'active';
  if (queue.unresolvedUnits.includes(unitId)) return 'upcoming';
  return 'not-pending';
}

export function deriveUnitStatus(
  unitId: string,
  queue: QueueView,
  unitStates: TacticalTurnRailProps['unitStates'],
): UnitRailStatus {
  const state = unitStates[unitId];
  if (state?.destroyed) return 'destroyed';
  if (state?.hasRetreated && state.capturedBy !== undefined) return 'captured';
  if (state?.hasRetreated || state?.isWithdrawing) return 'withdrawn';
  // A unit shut down by order still acts in movement, to start up.
  const down =
    state?.shutdown &&
    !(state.manualShutdown && queue.phase === GamePhase.Movement);
  if (down || state?.hasEjected || state?.pilotConscious === false)
    return 'skipped';

  const progress = queueStatus(unitId, queue);
  if (progress === null) return 'standby';
  if (progress !== 'not-pending') return progress;
  // Side-less units never join the queue, so absence proves nothing.
  return state?.side ? 'completed' : 'standby';
}

/**
 * Status of a unit fog hides from the viewer: turn order only. Its committed
 * activation is public (the lock is how the queue moves on). Leaving the
 * queue without acting is not: that happens when the unit is destroyed, shut
 * down or ejected out of sight, so such a unit keeps reading as Pending, the
 * same as a live unit that has not acted.
 */
export function deriveHiddenUnitStatus(
  unitId: string,
  queue: QueueView,
  unitStates: TacticalTurnRailProps['unitStates'],
): UnitRailStatus {
  const progress = queueStatus(unitId, queue);
  if (progress === null) return 'standby';
  if (progress !== 'not-pending') return progress;
  const lock = unitStates[unitId]?.lockState;
  return lock === undefined ||
    lock === LockState.Pending ||
    lock === LockState.Planning
    ? 'upcoming'
    : 'completed';
}

// Filter in public turn order so an unseen loss cannot change a name,
// its position or the number in the bar. Never change phase eligibility.
export function pendingUnitIds(
  queue: IPhaseQueueProjection,
  isHidden: TacticalTurnRailProps['isHiddenFromViewer'],
  states: TacticalTurnRailProps['unitStates'],
): readonly string[] {
  const { activeUnitId, unresolvedUnits, initiativeOrder } = queue;
  // The visible queue alone cannot tell us when the last unseen turn ends.
  if (!unresolvedUnits.length && !queue.fogTurnInProgress) return [];
  const pending = initiativeOrder.filter(
    (id) =>
      unresolvedUnits.includes(id) ||
      (isHidden(id) &&
        deriveHiddenUnitStatus(id, queue, states) === 'upcoming'),
  );
  return activeUnitId && pending.includes(activeUnitId)
    ? [activeUnitId, ...pending.filter((id) => id !== activeUnitId)]
    : pending;
}

/** Token text; a prone unit that still owes its turn is flagged Prone. */
export function railStatusLabel(
  unit: Pick<IRailUnit, 'status' | 'prone'>,
  phase: GamePhase,
): string {
  const label =
    unit.status === 'completed'
      ? (PHASE_DONE_LABEL[phase] ?? 'Done')
      : STATUS_LABEL[unit.status];
  const owesTurn = unit.status === 'active' || unit.status === 'upcoming';
  return unit.prone && owesTurn ? `${label} · Prone` : label;
}
