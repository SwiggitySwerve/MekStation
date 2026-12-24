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
import { legPilotingModifiers } from './legModifiers';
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
  readonly destroyedLocations?: readonly string[];
  readonly unitType?: string;
  /** The unit sprinted this turn. */
  readonly sprintedThisTurn?: boolean;
  readonly pilotingSkill?: number;
  /** False when nobody is awake to roll; the check then fails (`resolvePSR`). */
  readonly pilotConscious?: boolean;
  /** Recorded only for the cockpits that change a piloting roll. */
  readonly cockpitType?: string;
  /** Destroyed sensor slots in the head, for a torso-mounted cockpit. */
  readonly headSensorHits?: number;
  /** The weather's lines, read off the unit (`weatherPilotingModifiers`). */
  readonly weatherModifiers?: ReturnType<typeof weatherPilotingModifiers>;
}

export interface IPSRModifierCalculationInput extends IPSRResolutionOptions {
  readonly psr: IPendingPSR;
  readonly componentDamage: IComponentDamageState;
  readonly pilotWounds: number;
}

interface INormalizedPSRResolutionOptions extends Pick<
  IUnitGameState,
  'neuralInterfaceMode' | 'hasDNICockpitMod'
> {
  readonly gyroType?: RepresentedGyroType;
  readonly optionalRules?: readonly string[];
  readonly unitQuirks: readonly string[];
  readonly pilotAbilities: readonly string[];
  readonly neuralInterfaceActive?: boolean;
  readonly isQuadMek: boolean;
  readonly isTripodMek?: boolean;
  readonly destroyedLocations?: readonly string[];
  readonly unitType?: string;
  readonly sprintedThisTurn?: boolean;
  readonly pilotingSkill?: number;
  readonly pilotConscious?: boolean;
  /** Recorded only for the cockpits that change a piloting roll. */
  readonly cockpitType?: string;
  /** Destroyed sensor slots in the head, for a torso-mounted cockpit. */
  readonly headSensorHits?: number;
  readonly weatherModifiers?: ReturnType<typeof weatherPilotingModifiers>;
}

type LegacyCalculatePSRModifiersArgs = readonly [
  psr: IPendingPSR,
  componentDamage: IComponentDamageState,
  pilotWounds: number,
  unitQuirks?: readonly string[] | IPSRResolutionOptions,
  pilotAbilities?: readonly string[],
  isQuadMek?: boolean,
  unitType?: string,
  pilotingSkill?: number,
];

type CalculatePSRModifiersArgs =
  | readonly [input: IPSRModifierCalculationInput]
  | LegacyCalculatePSRModifiersArgs;

interface INormalizedPSRModifierInput extends INormalizedPSRResolutionOptions {
  readonly psr: IPendingPSR;
  readonly componentDamage: IComponentDamageState;
  readonly pilotWounds: number;
}

const TERRAIN_PSR_TRIGGERS = new Set<PSRTrigger>([
  PSRTrigger.EnteringRubble,
  PSRTrigger.RunningRoughTerrain,
  PSRTrigger.MovingOnIce,
  PSRTrigger.EnteringWater,
  PSRTrigger.ExitingWater,
  PSRTrigger.Skidding,
  PSRTrigger.SwampBogDown,
  PSRTrigger.BuildingCollapse,
  PSRTrigger.BackwardLevelChange,
]);

function getPSRTrigger(psr: IPendingPSR): PSRTrigger {
  return (psr.reasonCode ?? psr.triggerSource) as PSRTrigger;
}

function isTerrainPSR(psr: IPendingPSR): boolean {
  return TERRAIN_PSR_TRIGGERS.has(getPSRTrigger(psr));
}

function isReadonlyStringArray(
  value: readonly string[] | IPSRResolutionOptions | undefined,
): value is readonly string[] {
  return Array.isArray(value);
}

export function normalizeResolutionOptions(
  unitQuirksOrOptions: readonly string[] | IPSRResolutionOptions | undefined,
  fallbackPilotAbilities: readonly string[],
  fallbackIsQuadMek: boolean,
  fallbackUnitType: string | undefined,
  fallbackPilotingSkill: number | undefined,
): INormalizedPSRResolutionOptions {
  if (isReadonlyStringArray(unitQuirksOrOptions)) {
    return {
      unitQuirks: unitQuirksOrOptions,
      pilotAbilities: fallbackPilotAbilities,
      isQuadMek: fallbackIsQuadMek,
      unitType: fallbackUnitType,
      pilotingSkill: fallbackPilotingSkill,
    };
  }

  const options = unitQuirksOrOptions ?? {};

  return {
    gyroType: options.gyroType,
    optionalRules: options.optionalRules,
    unitQuirks: options.unitQuirks ?? [],
    pilotAbilities: options.pilotAbilities ?? fallbackPilotAbilities,
    neuralInterfaceActive: options.neuralInterfaceActive,
    neuralInterfaceMode: options.neuralInterfaceMode,
    hasDNICockpitMod: options.hasDNICockpitMod,
    isQuadMek: options.isQuadMek ?? fallbackIsQuadMek,
    isTripodMek: options.isTripodMek,
    destroyedLocations: options.destroyedLocations,
    unitType: options.unitType ?? fallbackUnitType,
    pilotingSkill: options.pilotingSkill ?? fallbackPilotingSkill,
    pilotConscious: options.pilotConscious,
    cockpitType: options.cockpitType,
    headSensorHits: options.headSensorHits,
    weatherModifiers: options.weatherModifiers,
    sprintedThisTurn: options.sprintedThisTurn,
  };
}

function isModifierCalculationInput(
  value: CalculatePSRModifiersArgs[0],
): value is IPSRModifierCalculationInput {
  return typeof value === 'object' && 'psr' in value;
}

function normalizeModifierInput(
  args: CalculatePSRModifiersArgs,
): INormalizedPSRModifierInput {
  if (isModifierCalculationInput(args[0])) {
    const input = args[0];

    return {
      psr: input.psr,
      componentDamage: input.componentDamage,
      pilotWounds: input.pilotWounds,
      gyroType: input.gyroType,
      optionalRules: input.optionalRules,
      unitQuirks: input.unitQuirks ?? [],
      pilotAbilities: input.pilotAbilities ?? [],
      neuralInterfaceActive: input.neuralInterfaceActive,
      neuralInterfaceMode: input.neuralInterfaceMode,
      hasDNICockpitMod: input.hasDNICockpitMod,
      isQuadMek: input.isQuadMek ?? false,
      isTripodMek: input.isTripodMek,
      destroyedLocations: input.destroyedLocations,
      unitType: input.unitType,
      pilotingSkill: input.pilotingSkill,
      cockpitType: input.cockpitType,
      headSensorHits: input.headSensorHits,
      weatherModifiers: input.weatherModifiers,
      sprintedThisTurn: input.sprintedThisTurn,
    };
  }

  const legacyArgs = args as LegacyCalculatePSRModifiersArgs;
  const [
    psr,
    componentDamage,
    pilotWounds,
    unitQuirksOrOptions = [],
    pilotAbilities = [],
    isQuadMek = false,
    unitType,
    pilotingSkill,
  ] = legacyArgs;
  const options = normalizeResolutionOptions(
    unitQuirksOrOptions,
    pilotAbilities,
    isQuadMek,
    unitType,
    pilotingSkill,
  );

  return {
    psr,
    componentDamage,
    pilotWounds,
    ...options,
  };
}

/**
 * Every modifier of a piloting roll: the gyro, the legs, the cockpit, the
 * check's own modifier, quirks and pilot abilities. A wounded pilot rolls as
 * well as a healthy one, so `pilotWounds` is not read (MegaMek 48fcb2f64
 * Entity.java:8857-8935).
 */
export function calculatePSRModifiers(
  ...args: CalculatePSRModifiersArgs
): readonly IPSRModifier[] {
  const input = normalizeModifierInput(args);
  const { psr } = input;
  const modifiers: IPSRModifier[] = [];

  if (psr.automaticFailure || psr.fixedTargetNumber !== undefined) {
    appendAdditionalPSRModifier(psr, modifiers);
    return modifiers;
  }

  appendDamageStateModifiers(input, modifiers);
  appendCockpitModifiers(input, modifiers);
  for (const { name, value } of input.weatherModifiers ?? []) {
    appendModifier(modifiers, name, value, 'weather');
  }
  // Every piloting roll of a unit that sprinted takes +2 (Entity.java:8985,
  // getBasePilotingRoll() at 8851 reads the unit's own move).
  if (input.sprintedThisTurn) {
    appendModifier(modifiers, 'Sprinting', 2, 'movement');
  }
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

  if (!useLandingSpecificDamage) {
    appendGyroModifier(input, modifiers);
    modifiers.push(...legPilotingModifiers(input));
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

function usesAirMekLandingSpecificDamageModifiers(psr: IPendingPSR): boolean {
  return (
    psr.reasonCode === PSRTrigger.AirMekLanding ||
    psr.triggerSource === PSRTrigger.AirMekLanding
  );
}
