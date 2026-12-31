import type { ISandboxResets } from '@/types/battlefield/SandboxSetup';
/**
 * What a sandbox battle does by itself: puts damage, heat and ammunition back,
 * and finds a unit that is lost. Everything goes through the game master
 * corrections, so it is written to the battle's own log and nowhere else.
 */
import type {
  IGameSession,
  IGmCorrectionAppliedPayload,
} from '@/types/gameplay';

import {
  correctableAmmoBins,
  tracksHeat,
} from '@/utils/gameplay/gmCorrectionRules';
import { damageAsBuilt } from '@/utils/gameplay/gmDamageRules';
import {
  gmEquipmentCorrection,
  offeredHits,
} from '@/utils/gameplay/gmEquipmentCorrection';
import {
  getUnitLifecycle,
  getUnitOperability,
} from '@/utils/gameplay/unitOperability';

import type { InteractiveSession } from './InteractiveSession';

/**
 * Applies one correction unless the rules refuse it. One at a time, because
 * the engine records none of several when it refuses one.
 */
function apply(
  battle: InteractiveSession,
  correction: IGmCorrectionAppliedPayload,
): boolean {
  if (battle.getGmCorrectionRefusal(correction)) return false;
  battle.applyGmCorrection(correction);
  return true;
}

/** Takes back the unit's critical hits until the rules offer no more. */
function takeHitsBack(battle: InteractiveSession, unitId: string): void {
  // One hit taken back can free another, so the list is read again after each.
  const one = (): boolean =>
    offeredHits(battle.getSession()).some((hit) => {
      if (hit.unitId !== unitId) return false;
      const worked = gmEquipmentCorrection(
        battle.getSession(),
        hit.hitSequence,
      );
      return 'correction' in worked && apply(battle, worked.correction);
    });
  while (one());
}

/**
 * Puts what `what` names back on every unit on the field, as far as the rules
 * of the game master corrections allow.
 */
export function putBack(
  battle: InteractiveSession,
  what: ISandboxResets['eachTurn'],
): void {
  for (const unitId of Object.keys(battle.getSession().currentState.units)) {
    const unit = () => battle.getSession().currentState.units[unitId]!;
    if (!getUnitOperability(unit()).onField) continue;
    if (what.damage) {
      for (const correction of damageAsBuilt(battle.getSession(), unitId))
        apply(battle, correction);
      takeHitsBack(battle, unitId);
    }
    if (what.heat && tracksHeat(unit()))
      apply(battle, { family: 'heat', unitId, heat: 0 });
    if (what.ammo)
      for (const bin of correctableAmmoBins(battle.getSession(), unitId))
        apply(battle, {
          family: 'ammo',
          unitId,
          binId: bin.binId,
          remainingRounds: bin.maxRounds,
        });
  }
}

/**
 * The first unit that was destroyed or ejected from and is not in `known`.
 * A unit that retreated or was captured is not lost.
 */
export function lostUnit(
  session: IGameSession,
  known: ReadonlySet<string>,
): string | undefined {
  return Object.values(session.currentState.units).find((unit) => {
    const { standing } = getUnitLifecycle(unit);
    return (
      !known.has(unit.id) &&
      (standing.kind === 'destroyed' ||
        (standing.kind === 'exited' && standing.reason === 'ejected'))
    );
  })?.id;
}
