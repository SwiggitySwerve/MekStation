import type { IPilotDamageResult } from '@/types/gameplay';

import { hasRepresentedActiveEI } from '@/lib/spa/neuralInterface';

import type { CriticalHitEvent } from '../criticalHitResolution/types';
import type { D6Roller } from '../diceTypes';
import type { IResolveDamageResult, IUnitDamageState } from './types';

import { roll2d6 } from '../hitLocation';
import { applyPilotDamage } from './pilot';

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

/** Slots that went with a blown-off limb were not hit (Entity.java:13905). */
function criticalSlotHits(criticalEvents: readonly CriticalHitEvent[]): number {
  return criticalEvents.filter(
    ({ type, payload }) =>
      type === 'critical_hit_resolved' &&
      !('missing' in payload && payload.missing),
  ).length;
}

/**
 * The pilot wounds an implant passes on from one hit, and the unit afterwards.
 * VDNI rolls first and wounds on 8+: the plain kind for structure damage
 * (MegaMek 48fcb2f64 TWDamageManager.java:424-445), the buffered kind once for
 * each critical slot hit among `criticalEvents` (TWGameManager.java:20830-20855).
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
  /** One for each roll that wounded. */
  readonly vdni: readonly IPilotDamageResult[];
  readonly ei?: IPilotDamageResult;
} {
  const { criticalEvents, locationDamages, roller } = options;
  let state = options.state;
  if (
    hasPilotAbility(state, ARTIFICIAL_PAIN_SHUNT_PILOT_ABILITY_ID) ||
    state.neuralInterfaceActive === false
  ) {
    return { state, vdni: [] };
  }
  const structureHit = tookInternalStructureDamage(locationDamages);
  const rollFeedback = (wounds: (total: number) => boolean) => {
    if (!wounds(roll2d6(roller).total)) return undefined;
    const damage = applyPilotDamage(state, 1, 'neural_feedback', roller);
    state = damage.state;
    return damage.result;
  };

  const vdniRolls = hasPilotAbility(state, BUFFERED_VDNI_PILOT_ABILITY_ID)
    ? criticalSlotHits(criticalEvents)
    : Number(hasPilotAbility(state, VDNI_PILOT_ABILITY_ID) && structureHit);
  const vdni: IPilotDamageResult[] = [];
  for (let roll = 0; roll < vdniRolls; roll++) {
    const wound = rollFeedback(
      (total) => total >= NEURAL_FEEDBACK_TARGET_NUMBER,
    );
    if (wound) vdni.push(wound);
  }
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
