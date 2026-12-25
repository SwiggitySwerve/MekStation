import type {
  IAmmoExplosionPayload,
  IAmmoSlotState,
  IGameSession,
  IGameState,
  IGmCorrectionAppliedPayload,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { Facing, GameEventType, GamePhase, GameStatus } from '@/types/gameplay';

import { isSlotCriticalEffectCandidate } from './criticalHitResolution/resolverState';
import { phaseLockedActors } from './gameSessionActivation';
import { applyObjectiveProgress } from './gameState/objectiveReducer';
import { gmAttackRefusal } from './gmAttackCorrection';
import { damageRefusal, UNCHANGED, type Correction } from './gmDamageRules';
import { gmEquipmentRefusal } from './gmEquipmentCorrection';
import { coordToKey } from './hexMath';
import { gridForForcedMovement } from './movement/occupancy';
import { isGroundedDropShipOccupant } from './movement/stacking';
import { evaluateObjectiveOutcome } from './objectives/objectiveEngine';
import { getUnitOperability } from './unitOperability';

/** Units held to another unit, which moving alone would leave half linked. */
function isLinked(state: IGameState, unit: IUnitGameState): boolean {
  return (
    unit.grappledUnitId !== undefined ||
    unit.isSwarming === true ||
    unit.isPassenger === true ||
    unit.isMakingDFA === true ||
    unit.isMakingDisplacementAttack === true ||
    unit.targetedByDisplacementAttackerId !== undefined ||
    Object.values(state.units).some(
      (other) =>
        other.combatState?.kind === 'squad' &&
        other.combatState.state.swarmingUnitId === unit.id,
    )
  );
}

/** Events that show a unit has begun to act in a phase. */
const DECLARATIONS: ReadonlySet<GameEventType> = new Set([
  GameEventType.MovementDeclared,
  GameEventType.AttackDeclared,
  GameEventType.PhysicalAttackDeclared,
]);

function initiativeRefusal(
  session: IGameSession,
  { winner, firstMover }: Correction<'initiative'>,
): string | undefined {
  const state = session.currentState;
  const { turn, phase } = state;
  if (phase === GamePhase.Heat || phase === GamePhase.End)
    return 'This turn has no unit activations left, so the order cannot change.';
  const rolled = session.events.some(
    (event) =>
      event.turn === turn &&
      (event.type === GameEventType.InitiativeRolled ||
        event.type === GameEventType.InitiativeOrderSet),
  );
  // Without alternating turns, leaving the initiative phase rolls again.
  if (!rolled || (phase === GamePhase.Initiative && !state.sequencedTurns))
    return 'Initiative has not been rolled for this turn.';
  if (
    phaseLockedActors(session).size > 0 ||
    session.events.some(
      (event) =>
        event.turn === turn &&
        event.phase === phase &&
        DECLARATIONS.has(event.type),
    )
  )
    return 'A unit has already acted in this phase, so the order cannot change.';
  return winner === state.initiativeWinner && firstMover === state.firstMover
    ? UNCHANGED
    : undefined;
}

function objectiveRefusal(
  { config, currentState: state }: IGameSession,
  correction: Correction<'objective'>,
): string | undefined {
  const { objectiveId, controlSide, holdProgress } = correction;
  const marker = Object.values(state.objectives ?? {}).find(
    (held) => held.id === objectiveId,
  );
  if (!marker) return 'This battle has no such objective.';
  const most = Math.max(0, marker.holdTurnsRequired - 1);
  if (
    !Number.isSafeInteger(holdProgress) ||
    holdProgress < 0 ||
    holdProgress > most
  )
    return `Turns held must be a whole number, 0 to ${most}: a correction never itself wins the battle.`;
  if (
    controlSide === marker.controlSide &&
    holdProgress === marker.holdProgress
  )
    return UNCHANGED;
  const decided = (held: IGameState): boolean =>
    evaluateObjectiveOutcome(held, config.turnLimit) !== null;
  return decided(applyObjectiveProgress(state, correction)) && !decided(state)
    ? 'This would decide the battle, and a correction never itself wins it.'
    : undefined;
}

/** Whether the unit keeps a heat level: BattleMechs and aerospace do. */
export function tracksHeat(unit: IUnitGameState): boolean {
  return !unit.combatState || unit.combatState.kind === 'aero';
}

/**
 * Why a bin is lost for good, or undefined while it can still hold rounds: it
 * exploded, a critical hit took its slot, or its location is gone. An emptied
 * bin is not lost.
 */
function lostBinRefusal(
  session: IGameSession,
  unit: IUnitGameState,
  { binId, location }: IAmmoSlotState,
): string | undefined {
  const lost = (how: string) =>
    `This ammunition bin ${how}; a correction does not restore a bin.`;
  const exploded = session.events.some((event) => {
    if (event.type !== GameEventType.AmmoExplosion) return false;
    const payload = event.payload as IAmmoExplosionPayload;
    return payload.unitId === unit.id && payload.binId === binId;
  });
  if (exploded) return lost('has exploded');
  const destroyed = Object.values(unit.criticalSlotManifest ?? {})
    .flat()
    .some(
      (slot) =>
        (slot.ammoBinId === binId || slot.pairedAmmoBinId === binId) &&
        !isSlotCriticalEffectCandidate(slot),
    );
  if (destroyed) return lost('is destroyed');
  // A vehicle names its bin's location in lower case.
  return unit.destroyedLocations.some(
    (gone) => gone.toLowerCase() === location.toLowerCase(),
  )
    ? lost('is in a destroyed location')
    : undefined;
}

/** The unit's bins whose rounds a GM can set. */
export function correctableAmmoBins(
  session: IGameSession,
  unitId: string,
): readonly IAmmoSlotState[] {
  const unit = session.currentState.units[unitId];
  return unit
    ? Object.values(unit.ammoState ?? {}).filter(
        (bin) => !lostBinRefusal(session, unit, bin),
      )
    : [];
}

function ammoRefusal(
  session: IGameSession,
  unit: IUnitGameState,
  { binId, remainingRounds }: Correction<'ammo'>,
): string | undefined {
  const bins = unit.ammoState ?? {};
  if (Object.keys(bins).length === 0)
    return 'This unit has no tracked ammunition.';
  const bin = bins[binId];
  if (!bin) return 'This unit has no such ammunition bin.';
  const lost = lostBinRefusal(session, unit, bin);
  if (lost) return lost;
  if (
    !Number.isSafeInteger(remainingRounds) ||
    remainingRounds < 0 ||
    remainingRounds > bin.maxRounds
  )
    return `Rounds must be a whole number, 0 to ${bin.maxRounds}.`;
  return remainingRounds === bin.remainingRounds ? UNCHANGED : undefined;
}

/**
 * Why this battle takes no GM correction from somebody who plays in it, or
 * undefined. The answer names no unit, as the one who asks may not know which
 * are there. A host who only watches knows them all and may correct it.
 */
export function closedToGmCorrections({
  config,
}: IGameSession): string | undefined {
  return config.fogOfWar
    ? 'A battle with hidden information takes no corrections.'
    : undefined;
}

/**
 * Why a GM correction cannot be applied to this battle, or undefined when it
 * can. The preview and the engine both ask here. The answer can name what is
 * hidden: whoever takes the order asks `closedToGmCorrections` first.
 */
export function getGmCorrectionRefusal(
  session: IGameSession,
  grid: IHexGrid,
  correction: IGmCorrectionAppliedPayload,
): string | undefined {
  const state = session.currentState;
  if (state.status !== GameStatus.Active) return 'This battle is not in play.';
  if (correction.family === 'initiative')
    return initiativeRefusal(session, correction);
  if (correction.family === 'objective')
    return objectiveRefusal(session, correction);
  // It says itself what became of a lost unit.
  if (correction.family === 'equipment')
    return gmEquipmentRefusal(session, correction);
  const unit = state.units[correction.unitId];
  if (!unit) return 'This unit is not in this battle.';
  if (!getUnitOperability(unit).onField)
    return 'This unit has left the battle.';

  if (correction.family === 'damage')
    return damageRefusal(session, unit, correction);

  if (correction.family === 'attack')
    return gmAttackRefusal(session, correction);

  if (correction.family === 'ammo')
    return ammoRefusal(session, unit, correction);

  if (correction.family === 'rescue')
    return isLinked(state, unit)
      ? 'This unit is linked to another unit and cannot be rescued.'
      : undefined;

  if (correction.family === 'heat') {
    if (!tracksHeat(unit)) return 'This kind of unit does not track heat.';
    if (!Number.isSafeInteger(correction.heat) || correction.heat < 0)
      return 'Heat must be a whole number, 0 or more.';
    return correction.heat === unit.heat ? UNCHANGED : undefined;
  }

  const facings: readonly unknown[] = Object.values(Facing);
  if (
    !facings.includes(correction.facing) ||
    !facings.includes(correction.secondaryFacing)
  )
    return 'Choose one of the six facings.';
  const { q, r } = correction.position;
  if (q === unit.position.q && r === unit.position.r) {
    return correction.facing === unit.facing &&
      correction.secondaryFacing === (unit.secondaryFacing ?? unit.facing)
      ? UNCHANGED
      : undefined;
  }
  const key = coordToKey(correction.position);
  if (!grid.hexes.has(key)) return `Hex ${q},${r} is not on the map.`;
  if (isLinked(state, unit))
    return 'This unit is linked to another unit and cannot be moved.';
  if (unit.isStuck) return 'This unit is stuck and cannot be moved.';
  if (isGroundedDropShipOccupant(unit))
    return 'A grounded DropShip cannot be moved.';
  const { stackingViolator } = gridForForcedMovement(grid, state.units);
  return stackingViolator(unit.id, correction.position, new Set())
    ? `Another unit already holds hex ${q},${r}.`
    : undefined;
}
