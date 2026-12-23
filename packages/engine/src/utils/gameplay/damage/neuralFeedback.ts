import { hasRepresentedActiveEI } from '@/lib/spa/neuralInterface';
import { IPilotDamageResult } from '@/types/gameplay';

import type { CriticalHitEvent } from '../criticalHitResolution/types';
import type { D6Roller } from '../diceTypes';

import { roll2d6 } from '../hitLocation';
import { applyPilotDamage } from './pilot';
import { IResolveDamageResult, IUnitDamageState } from './types';

const VDNI_PILOT_ABILITY_ID = 'vdni';
const BUFFERED_VDNI_PILOT_ABILITY_ID = 'bvdni';
const ARTIFICIAL_PAIN_SHUNT_PILOT_ABILITY_ID = 'artificial_pain_shunt';
const NEURAL_FEEDBACK_TARGET_NUMBER = 8;
const EI_FEEDBACK_AVOID_NUMBER = 7;

function hasPilotAbility(state: IUnitDamageState, abilityId: string): boolean {
  return state.pilotAbilities?.includes(abilityId) ?? false;
}

function tookInternalStructureDamage(
  locationDamages: IResolveDamageResult['result']['locationDamages'],
): boolean {
  return locationDamages.some((locDamage) => locDamage.structureDamage > 0);
}

function resolvedCriticalSlotHit(
  criticalEvents: readonly CriticalHitEvent[],
): boolean {
  return criticalEvents.some((event) => event.type === 'critical_hit_resolved');
}

/**
 * The pilot wounds an implant passes on from one hit, and the unit afterwards.
 * VDNI rolls first and wounds on 8+: the plain kind for structure damage
 * (MegaMek 48fcb2f64 TWDamageManager.java:424-445), the buffered kind for a
 * critical slot hit among `criticalEvents`, one roll however many slots
 * (TWGameManager.java:20830-20855 rolls for each slot, which this does not).
 * A caller that rolls criticals itself passes them with no `locationDamages`,
 * so only the buffered kind can roll. Enhanced imaging rolls for structure
 * damage and wounds under 7
 * (TWDamageManager.java:447-449,521-558). A pain shunt stops both, and a pilot
 * with neither implant draws no die.
 */
export function resolveNeuralFeedback(options: {
  readonly state: IUnitDamageState;
  readonly locationDamages: IResolveDamageResult['result']['locationDamages'];
  readonly criticalEvents: readonly CriticalHitEvent[];
  readonly roller?: D6Roller;
}): {
  readonly state: IUnitDamageState;
  readonly vdni?: IPilotDamageResult;
  readonly ei?: IPilotDamageResult;
} {
  const { criticalEvents, locationDamages, roller } = options;
  let state = options.state;
  if (
    hasPilotAbility(state, ARTIFICIAL_PAIN_SHUNT_PILOT_ABILITY_ID) ||
    state.neuralInterfaceActive === false
  ) {
    return { state };
  }
  const structureHit = tookInternalStructureDamage(locationDamages);
  const rollFeedback = (wounds: (total: number) => boolean) => {
    if (!wounds(roll2d6(roller).total)) return undefined;
    const damage = applyPilotDamage(state, 1, 'neural_feedback', roller);
    state = damage.state;
    return damage.result;
  };

  const vdniRolls = hasPilotAbility(state, BUFFERED_VDNI_PILOT_ABILITY_ID)
    ? resolvedCriticalSlotHit(criticalEvents)
    : hasPilotAbility(state, VDNI_PILOT_ABILITY_ID) && structureHit;
  const vdni = vdniRolls
    ? rollFeedback((total) => total >= NEURAL_FEEDBACK_TARGET_NUMBER)
    : undefined;
  const ei =
    structureHit &&
    hasRepresentedActiveEI(
      state.pilotAbilities ?? [],
      state.neuralInterfaceActive,
    )
      ? rollFeedback((total) => total < EI_FEEDBACK_AVOID_NUMBER)
      : undefined;

  return { state, vdni, ei };
}
