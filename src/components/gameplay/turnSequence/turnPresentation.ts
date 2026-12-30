import type { AppIconName } from '@/components/ui/AppIcon';

import {
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  type IGameState,
  type IInitiativeRolledPayload,
  type IPhaseChangedPayload,
  type MoraleLevel,
} from '@/types/gameplay';
import { battleSides, isFreeForAll } from '@/utils/gameplay/battleSides';
import { openGhostTargetGear } from '@/utils/gameplay/electronicWarfare/ghostTargets';
import {
  entersEarlyPhysical,
  isEarlyPhysical,
} from '@/utils/gameplay/physicalTiming';
import { TURN_STAGE_NAMES } from '@/utils/gameplay/turnStageNames';
import { isPhaseActivationEligible } from '@/utils/gameplay/unitOperability';

import { lobbySideName, sideName, type LobbySideNames } from '../sideLook';

/** Shared by local and hosted turns so passing reads the same in both. */
export const EARLY_MELEE_GUIDANCE =
  'An early attack uses this round’s melee. Pass to keep ordinary melee, but give up charge and DFA.';

export const SHOTS_LOCK_GUIDANCE =
  'Declared shots resolve together when shooting locks.';

export const GHOST_TARGET_GUIDANCE =
  'Name a ghost target, or pass. Nobody fires before every ghost target is named.';

/**
 * Why the unit may not attack now: it still names its ghost targets, or it
 * evades, which bars attacks but still needs the activation's normal lock.
 */
export function attackPassReason(
  state: IGameState,
  actorId: string | null,
  viewer: GameSide | null,
): string | null {
  if (
    !state.sequencedTurns ||
    !actorId ||
    !viewer ||
    (state.phase !== GamePhase.WeaponAttack &&
      state.phase !== GamePhase.PhysicalAttack)
  )
    return null;
  const actor = state.units[actorId];
  if (actor?.side !== viewer) return null;
  if (openGhostTargetGear(state, actor).length > 0)
    return GHOST_TARGET_GUIDANCE;
  return actor.isEvading
    ? 'Evading units cannot attack. Pass to end this activation.'
    : null;
}

/** The short word beside Pass for a reason from {@link attackPassReason}. */
export function attackPassLabel(reason: string): string {
  return reason === GHOST_TARGET_GUIDANCE ? 'Ghost Targets' : 'Evading';
}

function stageName(phase: GamePhase, early: boolean): string {
  if (phase === GamePhase.End) return 'End of Round';
  return early ? 'Early Melee' : TURN_STAGE_NAMES[phase];
}

export function turnStage(state: IGameState, names?: LobbySideNames): string {
  if (state.status === GameStatus.Completed)
    return state.result
      ? battleOutcomeLabel(state.result.winner, battleSides(state.units), names)
      : 'Complete';
  return stageName(state.phase, isEarlyPhysical(state));
}

export function phaseEntryStage(entry: IPhaseChangedPayload): string {
  return stageName(entry.toPhase, entersEarlyPhysical(entry));
}

/** Neutral side names shared by turn texts for seatless viewers. */
export function turnSideLabel(
  side: GameSide,
  sides?: readonly GameSide[],
): string {
  return sideName(side, sides);
}

export function battleOutcomeLabel(
  winner: GameSide | 'draw',
  sides?: readonly GameSide[],
  names?: LobbySideNames,
): string {
  return winner === 'draw'
    ? 'Draw'
    : `${lobbySideName(winner, sides, names)} wins`;
}

/** Title-case a morale level for display (`ROUTED` → `Routed`). */
export function moraleLabel(level: MoraleLevel): string {
  return level.charAt(0) + level.slice(1).toLowerCase();
}

function score(roll: number, modifier = 0, total = roll + modifier) {
  const label =
    modifier === 0
      ? String(total)
      : `${roll} ${modifier < 0 ? '−' : '+'} ${Math.abs(modifier)} = ${total}`;
  return { label, total };
}

interface IInitiativeScores {
  readonly player: string;
  readonly opponent: string;
  readonly tied: boolean;
}

/** The same dice and modifiers appear during the decision and in history. */
export function initiativeScores(
  roll: IInitiativeRolledPayload,
  openBattle = false,
): IInitiativeScores {
  const player = score(roll.playerRoll, roll.playerModifier, roll.playerTotal);
  const opponent = score(
    roll.opponentRoll,
    roll.opponentModifier,
    roll.opponentTotal,
  );
  return {
    player: player.label,
    opponent: opponent.label,
    // Open battles omit both totals for unmodified rolls. Under fog a
    // displayed roll can lack a private modifier, even on both sides.
    tied:
      player.total === opponent.total &&
      (openBattle ||
        (roll.playerTotal !== undefined && roll.opponentTotal !== undefined)),
  };
}

/** Which sides rolled initiative again with Tactical Genius, if any. */
export function initiativeRerolls(
  roll: IInitiativeRolledPayload,
  name: (side: GameSide) => string = turnSideLabel,
): string {
  return [roll.tacticalGeniusRerollSide, roll.tacticalGeniusSecondRerollSide]
    .flatMap((side) =>
      side ? [`${name(side)} rolled again (Tactical Genius)`] : [],
    )
    .join(', ');
}

/** The side as the viewer reads it: theirs, the enemy, or its neutral name. */
function viewedSide(
  side: GameSide,
  viewer: GameSide | null,
  sides: readonly GameSide[],
): string {
  if (!viewer) return turnSideLabel(side, sides);
  if (side === viewer) return 'Your side';
  // With several enemies "the enemy" would not say which one.
  return isFreeForAll(sides) ? turnSideLabel(side, sides) : 'The enemy';
}

/** Sides with an eligible unit still pending or planning this phase. */
function sidesLeftToAct(state: IGameState): GameSide[] {
  const sides = new Set<GameSide>();
  for (const unit of Object.values(state.units)) {
    if (
      isPhaseActivationEligible(unit, state.phase) &&
      (unit.lockState === LockState.Pending ||
        unit.lockState === LockState.Planning)
    )
      sides.add(unit.side);
  }
  return battleSides(state.units).filter((side) => sides.has(side));
}

/**
 * Whether a unit has acted in this phase, also when it is lost since: every
 * unit starts the phase pending. A partial roster also shows it by the side
 * acting now, without telling how many units did.
 */
function phaseHasBegun(state: IGameState): boolean {
  const activeSide = state.fogView?.activeSide;
  return (
    (!!activeSide && activeSide !== state.firstMover) ||
    Object.values(state.units).some(
      (unit) =>
        unit.lockState !== LockState.Pending &&
        unit.lockState !== LockState.Planning,
    )
  );
}

function alternationCue(
  state: IGameState,
  viewer: GameSide | null,
  remaining: string,
  done: string,
  both: string,
): string {
  // A partial roster cannot tell us which sides still have orders.
  if (state.fogView) {
    const { activeSide } = state.fogView;
    return activeSide
      ? `${viewedSide(activeSide, viewer, battleSides(state.units))} acts next.`
      : done;
  }
  const sides = sidesLeftToAct(state);
  if (sides.length === 0) return done;
  if (sides.length === 1)
    return `${viewedSide(sides[0], viewer, battleSides(state.units))} ${remaining}`;
  return both;
}

export function turnInstruction(
  state: IGameState,
  viewer: GameSide | null,
): string {
  if (state.status === GameStatus.Completed) return 'Battle complete.';
  const sides = battleSides(state.units);
  const freeForAll = isFreeForAll(sides);
  const order = state.firstMover
    ? `${viewedSide(state.firstMover, viewer, sides)} goes first. `
    : '';
  switch (state.phase) {
    case GamePhase.Initiative:
      if (freeForAll)
        return state.firstMover
          ? `${order}The lowest total acts first.`
          : `${viewer ? 'Roll' : 'Waiting for'} initiative. The lowest total acts first.`;
      if (!state.initiativeWinner)
        return viewer === null
          ? 'Waiting for initiative. Winner moves first or defers.'
          : 'Roll initiative. Winner moves first or defers.';
      return state.initiativeWinner === viewer
        ? 'You won initiative. Choose which side acts first.'
        : `${viewedSide(state.initiativeWinner, viewer, sides)} won initiative and chooses which side acts first.`;
    case GamePhase.Movement:
      return (
        (phaseHasBegun(state) ? '' : order) +
        alternationCue(
          state,
          viewer,
          'moves its remaining units.',
          'Every unit has moved.',
          'Sides alternate moves.',
        ) +
        ' Routes stay on the map until movement locks.'
      );
    case GamePhase.WeaponAttack:
      return (
        (phaseHasBegun(state) ? '' : order) +
        alternationCue(
          state,
          viewer,
          'declares its remaining shots.',
          'Every unit has declared.',
          'Sides alternate declarations.',
        ) +
        ' All shots take effect together when shooting locks.'
      );
    case GamePhase.PhysicalAttack:
      if (!isEarlyPhysical(state))
        return 'Adjacent survivors can fight if they did not attack in early melee.';
      return viewer === null
        ? 'Charges, Death From Above and Street Fighter attacks resolve before shooting. These attackers cannot fight again this round.'
        : 'Declare a charge, Death From Above or Street Fighter attack now. It resolves before shooting and uses your melee for the round. A charge or Death From Above also gives up shooting.';
    case GamePhase.Heat:
      return viewer === null
        ? 'Surviving units gain heat and cool down.'
        : 'Apply heat and cooling to surviving units.';
    case GamePhase.End:
      return viewer === null
        ? `The round ends. ${freeForAll ? 'Every side rolls' : 'Both sides roll'} initiative again.`
        : 'Finish this round, then roll initiative again.';
  }
}

/** In older games a player rolls and begins the round in one action, even
 * when a first mover is present. The GM can still advance directly. */
export function playerPhaseAction(state: IGameState, legacyLabel?: string) {
  const original = state.sequencedTurns ? undefined : legacyLabel;
  if (!state.sequencedTurns && state.phase === GamePhase.Initiative)
    return { label: original ?? 'Roll Initiative', icon: 'roll' as const };
  return { label: original ?? advanceLabel(state), icon: advanceIcon(state) };
}

/** The picture for what `advanceLabel` says. */
export function advanceIcon(state: IGameState): AppIconName {
  switch (state.phase) {
    case GamePhase.Initiative:
      return state.firstMover ? 'movement' : 'roll';
    case GamePhase.Movement:
    case GamePhase.WeaponAttack:
      return 'lock';
    case GamePhase.PhysicalAttack:
      return 'swords';
    case GamePhase.Heat:
      return 'flame';
    case GamePhase.End:
      return 'end-turn';
  }
}

export function advanceLabel(state: IGameState): string {
  switch (state.phase) {
    case GamePhase.Initiative:
      return state.firstMover ? 'Start movement' : 'Roll Initiative';
    case GamePhase.Movement:
      return 'Lock Movement';
    case GamePhase.WeaponAttack:
      return 'Lock Shooting';
    case GamePhase.PhysicalAttack:
      return isEarlyPhysical(state) ? 'Resolve Early Melee' : 'Resolve Melee';
    case GamePhase.Heat:
      return 'Resolve Heat';
    case GamePhase.End:
      return 'End Round';
  }
}
