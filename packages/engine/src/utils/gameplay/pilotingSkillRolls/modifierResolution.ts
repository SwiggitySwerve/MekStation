/**
 * PSR modifier calculation.
 */

import type {
  IComponentDamageState,
  IPendingPSR,
  IUnitGameState,
} from '@/types/gameplay';

import { hasRepresentedActiveEI } from '@/lib/spa/neuralInterface';

import type { weatherPilotingModifiers } from './weatherModifiers';

import {
  type RepresentedGyroType,
  gyroPsrModifierForType,
  gyroPsrModifierName,
  isGyroDestroyedForType,
} from '../gyroRules';
import { calculatePilotingQuirkPSRModifier } from '../quirkModifiers';
import {
  calculateNeuralInterfacePilotingModifier,
  getAnimalMimicryPSRModifier,
  getFrogmanWaterPSRModifier,
  getManeuveringAceFlankingTurningModifier,
  getManeuveringAceOutOfControlModifier,
  getManeuveringAceSkidModifier,
  getMountaineerRubblePSRModifier,
  getSwampBeastBogDownPSRModifier,
} from '../spaModifiers';
import { cockpitPilotingModifiers } from './cockpitModifier';
import { reactorShutdownPSRModifier } from './environmentFactories';
import { takesGround } from './ground';
import { legPilotingModifiers } from './legModifiers';
import { getPSRTrigger, isTerrainPSR } from './psrTrigger';
import { type IPSRModifier, PSRTrigger } from './types';

export interface IPSRResolutionOptions extends Pick<
  IUnitGameState,
  'neuralInterfaceMode' | 'hasDNICockpitMod'
> {
  readonly gyroType?: RepresentedGyroType;
  readonly optionalRules?: readonly string[];
  readonly unitQuirks?: readonly string[];
  readonly pilotAbilities?: readonly string[];
  readonly neuralInterfaceActive?: boolean;
  readonly isQuadMek?: boolean;
  /** Tripod BattleMech; with `destroyedLocations` drives the tripod bonus. */
  readonly isTripodMek?: boolean;
  /**
   * Only on a QuadVee on its tracks or wheels: whether a leg, or the track or
   * wheel in it, is lost.
   */
  readonly motiveDamage?: boolean;
  /** A QuadVee that changes mode this turn. */
  readonly convertingNow?: boolean;
  readonly destroyedLocations?: readonly string[];
  readonly unitType?: string;
  /** The unit sprinted this turn. */
  readonly sprintedThisTurn?: boolean;
  /** What the crew's campaign fatigue adds (`pilotingFatigueModifier`). */
  readonly fatigueModifier?: number;
  /** What a taser's interference adds (`shockPilotingModifier`). */
  readonly shockModifier?: number;
  readonly pilotingSkill?: number;
  /** False when nobody is awake to roll; the check then fails (`resolvePSR`). */
  readonly pilotConscious?: boolean;
  /** Recorded only for the cockpits that change a piloting roll. */
  readonly cockpitType?: string;
  /** Destroyed sensor slots in the head, for a torso-mounted cockpit. */
  readonly headSensorHits?: number;
  /** A FrankenMek's legs from different 'Mechs. */
  readonly unlikeLegsModifier?: number;
  readonly pilotSeatModifier?: number;
  /** The weather's lines, read off the unit (`weatherPilotingModifiers`). */
  readonly weatherModifiers?: ReturnType<typeof weatherPilotingModifiers>;
  /** What the ground adds (`groundUnder`); some checks do not take it. */
  readonly groundModifier?: number;
}

export interface IPSRModifierCalculationInput extends IPSRResolutionOptions {
  readonly psr: IPendingPSR;
  readonly componentDamage: IComponentDamageState;
  readonly pilotWounds: number;
}

/** The roll's facts with the three defaults filled in. */
interface INormalizedPSRModifierInput extends IPSRModifierCalculationInput {
  readonly unitQuirks: readonly string[];
  readonly pilotAbilities: readonly string[];
  readonly isQuadMek: boolean;
}

/**
 * Every modifier of a piloting roll: the gyro, the legs, the cockpit, the
 * check's own modifier, quirks and pilot abilities. A wounded pilot rolls as
 * well as a healthy one, so `pilotWounds` is not read (MegaMek 48fcb2f64
 * Entity.java:8857-8935).
 */
export function calculatePSRModifiers(
  facts: IPSRModifierCalculationInput,
): readonly IPSRModifier[] {
  const input: INormalizedPSRModifierInput = {
    ...facts,
    unitQuirks: facts.unitQuirks ?? [],
    pilotAbilities: facts.pilotAbilities ?? [],
    isQuadMek: facts.isQuadMek ?? false,
  };
  const { psr } = input;
  const modifiers: IPSRModifier[] = [];

  // A lost leg fails without a roll, but the pilot still rolls against the whole
  // total to avoid a wound (TWGameManager.java:25176).
  if (
    (psr.automaticFailure && psr.reasonCode !== PSRTrigger.LegDestroyed) ||
    psr.fixedTargetNumber !== undefined
  ) {
    appendAdditionalPSRModifier(psr, modifiers);
    return modifiers;
  }

  appendDamageStateModifiers(input, modifiers);
  appendCockpitModifiers(input, modifiers);
  for (const { name, value } of input.weatherModifiers ?? []) {
    appendModifier(modifiers, name, value, 'weather');
  }
  if (takesGround(psr)) {
    appendModifier(modifiers, 'Ground', input.groundModifier ?? 0, 'terrain');
  }
  // Every piloting roll of a unit that sprinted takes +2 (Entity.java:8985,
  // getBasePilotingRoll() at 8851 reads the unit's own move).
  if (input.sprintedThisTurn) {
    appendModifier(modifiers, 'Sprinting', 2, 'movement');
  }
  appendModifier(
    modifiers,
    'Pilot Fatigue',
    input.fatigueModifier ?? 0,
    'fatigue',
  );
  appendModifier(
    modifiers,
    'Taser Interference',
    input.shockModifier ?? 0,
    'shock',
  );
  appendAdditionalPSRModifier(psr, modifiers);
  appendQuirkModifier(input, modifiers);
  appendTriggerSpaModifiers(input, modifiers);
  appendUniversalSpaModifiers(input, modifiers);

  return modifiers;
}

function appendModifier(
  modifiers: IPSRModifier[],
  name: string,
  value: number,
  source: string,
): void {
  if (value !== 0) {
    modifiers.push({
      name,
      value,
      source,
    });
  }
}

function appendAdditionalPSRModifier(
  psr: IPendingPSR,
  modifiers: IPSRModifier[],
): void {
  appendModifier(
    modifiers,
    `${psr.reason} modifier`,
    psr.additionalModifier + reactorShutdownPSRModifier(psr),
    psr.triggerSource,
  );
}

function appendDamageStateModifiers(
  input: INormalizedPSRModifierInput,
  modifiers: IPSRModifier[],
): void {
  const useLandingSpecificDamage = usesAirMekLandingSpecificDamageModifiers(
    input.psr,
  );

  if (input.motiveDamage !== undefined) {
    // Tracks and wheels need no gyro, and one loss counts as much as four
    // (QuadVee.java:492-499).
    const value = input.motiveDamage ? 3 : 0;
    appendModifier(modifiers, 'Motive damage', value, 'leg');
  } else if (!useLandingSpecificDamage) {
    appendGyroModifier(input, modifiers);
    modifiers.push(...legPilotingModifiers(input));
    const unlike = input.unlikeLegsModifier ?? 0;
    appendModifier(modifiers, 'Unlike legs', unlike, 'leg');
  }
}

function appendCockpitModifiers(
  input: INormalizedPSRModifierInput,
  modifiers: IPSRModifier[],
): void {
  const { sensorHits } = input.componentDamage;
  for (const { name, value } of cockpitPilotingModifiers({
    ...input,
    sensorHits,
  })) {
    appendModifier(modifiers, name, value, 'cockpit');
  }
}

function appendGyroModifier(
  input: INormalizedPSRModifierInput,
  modifiers: IPSRModifier[],
): void {
  appendModifier(
    modifiers,
    gyroPsrModifierName(input.gyroType),
    gyroPsrModifierForType(input.componentDamage, input.gyroType, {
      optionalRules: input.optionalRules,
    }),
    'gyro',
  );
}

function appendQuirkModifier(
  input: INormalizedPSRModifierInput,
  modifiers: IPSRModifier[],
): void {
  const quirkModifier = calculatePilotingQuirkPSRModifier(
    input.unitQuirks,
    isTerrainPSR(input.psr),
    getPSRTrigger(input.psr),
    input.pilotingSkill,
    input.pilotAbilities,
    {
      mode: input.neuralInterfaceMode,
      hasDNICockpitMod: input.hasDNICockpitMod,
    },
  );

  appendModifier(modifiers, 'Piloting quirks', quirkModifier, 'quirk');
}

interface ITriggerSpaModifierRule {
  readonly trigger: PSRTrigger;
  readonly name: string;
  readonly calculate: (input: INormalizedPSRModifierInput) => number;
}

const TRIGGER_SPA_MODIFIER_RULES: readonly ITriggerSpaModifierRule[] = [
  {
    trigger: PSRTrigger.Skidding,
    name: 'Maneuvering Ace',
    calculate: (input) => getManeuveringAceSkidModifier(input.pilotAbilities),
  },
  {
    trigger: PSRTrigger.OutOfControl,
    name: 'Maneuvering Ace',
    calculate: (input) =>
      getManeuveringAceOutOfControlModifier(input.pilotAbilities),
  },
  {
    trigger: PSRTrigger.FlankingAndTurning,
    name: 'Maneuvering Ace',
    calculate: (input) =>
      getManeuveringAceFlankingTurningModifier(input.pilotAbilities),
  },
  {
    trigger: PSRTrigger.EnteringWater,
    name: 'Frogman',
    calculate: (input) =>
      getFrogmanWaterPSRModifier(
        input.pilotAbilities,
        input.psr.terrainLevel,
        input.unitType,
      ),
  },
  {
    trigger: PSRTrigger.EnteringRubble,
    name: 'Mountaineer',
    calculate: (input) => getMountaineerRubblePSRModifier(input.pilotAbilities),
  },
  {
    trigger: PSRTrigger.SwampBogDown,
    name: 'Swamp Beast',
    calculate: (input) => getSwampBeastBogDownPSRModifier(input.pilotAbilities),
  },
] as const;

function appendTriggerSpaModifiers(
  input: INormalizedPSRModifierInput,
  modifiers: IPSRModifier[],
): void {
  const trigger = getPSRTrigger(input.psr);

  for (const rule of TRIGGER_SPA_MODIFIER_RULES) {
    if (rule.trigger === trigger) {
      appendModifier(modifiers, rule.name, rule.calculate(input), 'spa');
    }
  }
}

function appendUniversalSpaModifiers(
  input: INormalizedPSRModifierInput,
  modifiers: IPSRModifier[],
): void {
  const animalMimicryModifier = getAnimalMimicryPSRModifier(
    input.pilotAbilities,
    input.isQuadMek,
  );
  appendModifier(modifiers, 'Animal Mimicry', animalMimicryModifier, 'spa');

  // Stacks with the DNI bonus below (MegaMek 48fcb2f64 Mek.java:4146-4165).
  const ei = hasRepresentedActiveEI(
    input.pilotAbilities,
    input.neuralInterfaceActive,
  );
  appendModifier(modifiers, 'Enhanced Imaging', ei ? -1 : 0, 'spa');

  const neuralInterfacePilotingModifier =
    calculateNeuralInterfacePilotingModifier(
      input.pilotAbilities,
      input.unitType,
      input.neuralInterfaceActive ?? true,
    );
  if (neuralInterfacePilotingModifier) {
    appendModifier(
      modifiers,
      neuralInterfacePilotingModifier.name,
      neuralInterfacePilotingModifier.value,
      'spa',
    );
  }
}

/**
 * A 'Mech with a destroyed gyro fails its piloting rolls. A QuadVee on tracks
 * or wheels, a landing AirMek and a MASC or supercharger check need no gyro
 * (MegaMek 48fcb2f64 Entity.java:8873-8884, 16472); one that converts does
 * (QuadVee.java:401-405).
 */
export function gyroCannotHold(input: IPSRModifierCalculationInput): boolean {
  return (
    input.psr.fixedTargetNumber === undefined &&
    (input.motiveDamage === undefined || input.convertingNow === true) &&
    !usesAirMekLandingSpecificDamageModifiers(input.psr) &&
    isGyroDestroyedForType(input.componentDamage, input.gyroType, {
      optionalRules: input.optionalRules,
    })
  );
}

function usesAirMekLandingSpecificDamageModifiers(psr: IPendingPSR): boolean {
  return (
    psr.reasonCode === PSRTrigger.AirMekLanding ||
    psr.triggerSource === PSRTrigger.AirMekLanding
  );
}
