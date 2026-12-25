import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { GmTacticalCommandId } from '@/lib/interventions';
import type {
  IGameSession,
  IGmCorrectionAppliedPayload,
  ITacticalCommandContext,
} from '@/types/gameplay';
import type { GmCombatInterventionCorrection } from '@/types/interventions';

import { gmCorrectionText } from '@/components/gameplay/EventLogDisplay.conditionText';
import {
  NO_ATTACK,
  uncorrectedAttack,
} from '@/components/gameplay/TacticalActionDock/gmAttackChoices';
import {
  NO_EQUIPMENT,
  noHitChosen,
} from '@/components/gameplay/TacticalActionDock/gmEquipmentChoices';
import { toGmCorrectionPayloads } from '@/lib/interventions';
import { battleSides } from '@/utils/gameplay/battleSides';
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
import { restorableHits } from '@/utils/gameplay/gmEquipmentCorrection';

export interface IPreviewedCommand {
  readonly commandId: GmTacticalCommandId;
  readonly correction?: GmCombatInterventionCorrection;
}

export const NOT_IN_PLAY = 'Only a battle in play can be corrected.';

/** The commands that write a battle event, and what each lacks without one. */
const NOTHING_TO_SET: Partial<Record<GmTacticalCommandId, string>> = {
  'gm.set-heat-ammo': 'Select a unit first.',
  'gm.set-position-facing': 'Select a unit first.',
  'gm.set-damage': 'Damage can be corrected only on BattleMechs and vehicles.',
  'gm.set-lifecycle': 'Select a unit first.',
  'gm.set-initiative': 'Initiative has not been rolled for this turn.',
  'gm.set-objective': 'This battle has no objectives.',
  'gm.correct-attack': NO_ATTACK,
  'gm.restore-equipment': NO_EQUIPMENT,
};

/**
 * The present values, which a preview holds until the GM edits one. A rescue
 * has no value: it names the unit.
 */
export function currentValueCorrection(
  session: IGameSession,
  commandId: GmTacticalCommandId,
  ctx: ITacticalCommandContext,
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
    const [hit] = restorableHits(session);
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
      const location = Object.keys(held?.armor ?? {})[0];
      if (!held || !location) return undefined;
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

/** What an approval does, in the words of its row in the battle log. */
export function correctionSummary(
  { units, currentState }: IGameSession,
  payloads: readonly IGmCorrectionAppliedPayload[],
): string | undefined {
  const [first] = payloads;
  if (!first) return undefined;
  const name = (id: string): string =>
    units.find((unit) => unit.id === id)?.name ?? 'A unit';
  const sides = battleSides(currentState.units);
  return [
    ...('unitId' in first ? [name(first.unitId)] : []),
    ...payloads.map((payload) => gmCorrectionText(payload, name, sides)),
  ].join(' · ');
}

interface IPlannedCorrection {
  /** The values that change something, each an event of its own. */
  readonly payloads: readonly IGmCorrectionAppliedPayload[];
  /** Why the live battle records none of them. */
  readonly refusal?: string;
}

/**
 * What the live battle would record for this value. A value that stays as it
 * is does not stop the other one, but a wrong one stops both. Heat and rounds
 * do not depend on each other, so what is allowed here still is after the
 * first of them is applied.
 */
export function plannedCorrection(
  { commandId, correction }: IPreviewedCommand,
  interactiveSession: InteractiveSession | null,
  networked: boolean,
): IPlannedCorrection {
  const refused = (refusal: string) => ({ payloads: [], refusal });
  const nothingToSet = NOTHING_TO_SET[commandId];
  if (!nothingToSet) return { payloads: [] };
  if (networked)
    return refused('Corrections work only in a battle played on this device.');
  if (!interactiveSession) return refused(NOT_IN_PLAY);
  const asked = (correction ? toGmCorrectionPayloads(correction) : []).map(
    (payload) => ({
      payload,
      refusal: interactiveSession.getGmCorrectionRefusal(payload),
    }),
  );
  if (asked.length === 0) return refused(nothingToSet);
  const changing = asked.filter(({ refusal }) => refusal !== UNCHANGED);
  if (changing.length === 0) return refused(UNCHANGED);
  const wrong = changing.find(({ refusal }) => refusal)?.refusal;
  return wrong
    ? refused(wrong)
    : { payloads: changing.map(({ payload }) => payload) };
}
