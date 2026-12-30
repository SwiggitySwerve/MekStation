/** What a correction form would set in the battle, solo and hosted. */
import type { GmTacticalCommandId } from '@/lib/interventions';
import type {
  IGameSession,
  IGmCorrectionAppliedPayload,
  ITacticalCommandContext,
} from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import { toGmCorrectionPayloads } from '@/lib/interventions';
import { correctableAttacks } from '@/utils/gameplay/gmAttackCorrection';
import {
  correctableAmmoBins,
  tracksHeat,
} from '@/utils/gameplay/gmCorrectionRules';
import {
  heldDamageValues,
  structureLocationOf,
  UNCHANGED,
} from '@/utils/gameplay/gmDamageRules';
import { offeredHits } from '@/utils/gameplay/gmEquipmentCorrection';

import { NO_ATTACK, uncorrectedAttack } from './gmAttackChoices';
import { NO_EQUIPMENT, noHitChosen } from './gmEquipmentChoices';

export interface IPreviewedCommand {
  readonly commandId: GmTacticalCommandId;
  readonly correction?: GmCombatInterventionCorrection;
}

/** The commands that write a battle event, and what each lacks without one. */
const NOTHING_TO_SET: Partial<Record<GmTacticalCommandId, string>> = {
  'gm.set-heat-ammo': 'Select a unit first.',
  'gm.set-position-facing': 'Select a unit first.',
  'gm.set-damage': 'Select a unit that has armor or troopers.',
  'gm.set-lifecycle': 'Select a unit first.',
  'gm.set-initiative': 'Initiative has not been rolled for this turn.',
  'gm.set-objective': 'This battle has no objectives.',
  'gm.correct-attack': NO_ATTACK,
  'gm.restore-equipment': NO_EQUIPMENT,
};

/** Whether this command sets a value of the battle. */
export const setsValue = (commandId: GmTacticalCommandId): boolean =>
  NOTHING_TO_SET[commandId] !== undefined;

/**
 * The present values, which a preview holds until the GM edits one. A rescue
 * has no value: it names the unit.
 */
export function currentValueCorrection(
  session: IGameSession,
  commandId: GmTacticalCommandId,
  ctx: Pick<ITacticalCommandContext, 'selectedUnitId' | 'activeUnitId'>,
): GmCombatInterventionCorrection | undefined {
  const state = session.currentState;
  if (commandId === 'gm.set-initiative') {
    return {
      family: 'turn-order',
      initiativeWinner: state.initiativeWinner,
      firstMover: state.firstMover,
    };
  }
  if (commandId === 'gm.correct-attack') {
    const latest = correctableAttacks(session).at(-1);
    return latest && uncorrectedAttack(latest);
  }
  if (commandId === 'gm.restore-equipment') {
    const [hit] = offeredHits(session);
    return hit && noHitChosen(hit.unitId);
  }
  if (commandId === 'gm.set-objective') {
    const marker = Object.values(state.objectives ?? {})[0];
    return marker
      ? {
          family: 'objective-state',
          objectiveId: marker.id,
          patch: {
            controlSide: marker.controlSide,
            holdProgress: marker.holdProgress,
          },
        }
      : undefined;
  }
  const unitId = ctx.selectedUnitId ?? ctx.activeUnitId;
  const unit = unitId ? state.units[unitId] : undefined;
  if (!unit) return undefined;
  switch (commandId) {
    case 'gm.set-heat-ammo': {
      // A unit without heat starts at its first bin, when it has one.
      const [bin] = tracksHeat(unit)
        ? []
        : correctableAmmoBins(session, unit.id);
      return bin
        ? {
            family: 'heat-ammo',
            unitId: unit.id,
            ammoState: { [bin.binId]: bin },
          }
        : { family: 'heat-ammo', unitId: unit.id, heat: unit.heat };
    }
    case 'gm.set-position-facing':
      return {
        family: 'reposition-facing',
        unitId: unit.id,
        position: unit.position,
        facing: unit.facing,
        secondaryFacing: unit.secondaryFacing ?? unit.facing,
      };
    case 'gm.set-damage': {
      const held = heldDamageValues(unit);
      const location = Object.keys(held.armor)[0];
      if (!location) return undefined;
      const inside = structureLocationOf(location);
      return {
        family: 'damage-critical',
        unitId: unit.id,
        armor: { [location]: held.armor[location] },
        structure: { [inside]: held.structure[inside] ?? 0 },
      };
    }
    case 'gm.set-lifecycle':
      return { family: 'lifecycle', unitId: unit.id, lifecycle: 'rescued' };
    default:
      return undefined;
  }
}

interface IPlannedCorrection {
  /** The values that change something, each an event of its own. */
  readonly payloads: readonly IGmCorrectionAppliedPayload[];
  /** Why the battle records none of them. */
  readonly refusal?: string;
}

/**
 * What the battle would record for this value. A value that stays as it is
 * does not stop the other one, but a wrong one stops both. Heat and rounds do
 * not depend on each other, so what is allowed here still is after the first
 * of them is applied.
 */
export function plannedCorrection(
  { commandId, correction }: IPreviewedCommand,
  refusalOf: (payload: IGmCorrectionAppliedPayload) => string | undefined,
): IPlannedCorrection {
  const asked = (correction ? toGmCorrectionPayloads(correction) : []).map(
    (payload) => ({ payload, refusal: refusalOf(payload) }),
  );
  if (asked.length === 0) {
    const choosingFirst =
      commandId === 'gm.set-initiative' &&
      correction?.family === 'turn-order' &&
      correction.initiativeWinner !== undefined &&
      correction.firstMover === undefined;
    return {
      payloads: [],
      refusal: choosingFirst
        ? 'Choose who moves first'
        : NOTHING_TO_SET[commandId],
    };
  }
  const changing = asked.filter(({ refusal }) => refusal !== UNCHANGED);
  if (changing.length === 0) return { payloads: [], refusal: UNCHANGED };
  const wrong = changing.find(({ refusal }) => refusal)?.refusal;
  return wrong
    ? { payloads: [], refusal: wrong }
    : { payloads: changing.map(({ payload }) => payload) };
}
