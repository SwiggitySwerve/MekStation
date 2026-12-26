import type { RangeBracket } from '@/types/gameplay';
import type {
  IAttackerState,
  ITargetState,
  IToHitCalculation,
  IToHitModifierDetail,
} from '@/types/gameplay';

import {
  DEFAULT_HOUSE_RULES,
  type RangedRules,
} from '@/types/gameplay/HouseRules';
import { hasSmallCraftUnitType } from '@/types/unit/AerospaceInterfaces';

import { computerAimModifiers } from '../aimedShots';
import { squadConcealmentModifiers } from '../battlearmor/stealth';
import { calculateStealthArmorModifier } from '../electronicWarfare/stealth';
import { infantryKind } from '../infantry/identity';
import {
  longArmRangeModifier,
  sameHexInfantryModifiers,
} from '../infantry/ranged';
import { hasGunneryAptitude } from '../naturalAptitude';
import { precisionModifier } from '../precisionRounds';
import {
  protoSensorRangeBlocked,
  protoSensorRangeBlockReason,
} from '../protomech/sensorRestrictions';
import {
  calculateAttackerQuirkModifiers,
  calculateTargetingQuirkModifier,
} from '../quirkModifiers';
import {
  calculateAttackerSPAModifiers,
  getSomeLikeItHotHeatPenaltyReduction,
} from '../spaModifiers';
import { aggregateModifiers } from './aggregation';
import { createBaseModifier, shotBaseModifier } from './baseModifier';
import { RANGE_MODIFIERS } from './constants';
import {
  calculateProneModifier,
  calculateImmobileModifier,
  calculatePilotWoundModifier,
  calculateSecondaryTargetModifier,
  calculateSensorDamageModifier,
  calculateActuatorDamageModifier,
  calculateProtoArmModifier,
  calculateShieldModifier,
  calculateAttackerProneModifier,
  calculateOutOfControlModifier,
  calculateAircraftSystemModifiers,
  calculateSpottingAttackerModifier,
  calculateIndirectFireModifier,
  calculateCalledShotModifier,
} from './damageModifiers';
import { calculateHeatModifier } from './environmentModifiers';
import {
  calculateTargetingComputerModifier,
  targetingComputerAidsShot,
} from './equipmentModifiers';
import {
  calculateAttackerMovementModifier,
  calculateTMM,
  calculateTargetEvasionModifier,
  calculateTargetSkiddedModifier,
  calculateTargetSprintedModifier,
  usesAerospaceMovement,
} from './movementModifiers';
import {
  calculateMinimumRangeModifier,
  getRangeModifierForBracket,
} from './rangeModifiers';
import {
  calculateSemiGuidedTagIndirectFireModifier,
  calculateSemiGuidedTagTargetMovementModifier,
  type ISemiGuidedTagToHitContext,
} from './semiGuidedTagModifiers';
import { resolveTargetCoverDefenseModifiers } from './targetCoverDefense';
import { calculateChinTurretPivotModifier } from './vehicleModifiers';
import { calculateWeaponAccuracyModifiers } from './weaponAccuracy';

export interface ICalculateToHitInput {
  readonly rules?: RangedRules;
  readonly attacker: IAttackerState;
  readonly target: ITargetState;
  readonly rangeBracket: RangeBracket;
  readonly range: number;
  readonly minRange?: number;
  readonly weaponId?: string;
  readonly semiGuidedTagContext?: ISemiGuidedTagToHitContext;
  /**
   * True when `rangeBracket` is a usable C3 spotter bracket rather than the
   * weapon's direct bracket. Ignored for indirect fire, which cannot use C3.
   */
  readonly c3BenefitApplied?: boolean;
  /** The weapon's own bracket, when C3 made `rangeBracket` a better one. */
  readonly directRangeBracket?: RangeBracket;
  /** Enemy ECM jams the C3 spotter, so only half the better bracket counts. */
  readonly c3UnderEcm?: boolean;
}

interface IResolvedCalculateToHitInput extends Omit<
  ICalculateToHitInput,
  'minRange'
> {
  readonly minRange: number;
}

type LegacyCalculateToHitArgs = readonly [
  attacker: IAttackerState,
  target: ITargetState,
  rangeBracket: RangeBracket,
  range: number,
  minRange?: number,
  weaponId?: string,
  semiGuidedTagContext?: ISemiGuidedTagToHitContext,
];

type CalculateToHitArgs =
  | readonly [input: ICalculateToHitInput]
  | LegacyCalculateToHitArgs;

function normalizeCalculateToHitInput(
  args: CalculateToHitArgs,
): IResolvedCalculateToHitInput {
  if (args.length === 1) {
    const { minRange = 0, ...input } = args[0];
    return { ...input, minRange };
  }

  const [
    attacker,
    target,
    rangeBracket,
    range,
    minRange = 0,
    weaponId,
    semiGuidedTagContext,
  ] = args;
  return {
    attacker,
    target,
    rangeBracket,
    range,
    minRange,
    ...(weaponId !== undefined ? { weaponId } : {}),
    ...(semiGuidedTagContext !== undefined ? { semiGuidedTagContext } : {}),
  };
}

function appendModifier(
  modifiers: IToHitModifierDetail[],
  modifier: IToHitModifierDetail | null | undefined,
): void {
  if (modifier) modifiers.push(modifier);
}

/**
 * MegaMek 48fcb2f64, Compute.java:1600-1650 replaces the Long/Extreme range
 * modifier with IMPOSSIBLE for a ProtoMech with 2 head criticals when C3 is
 * not in use. Infinity follows the OutOfRange precedent: capped to 13.
 */
function rangeModifier(
  attacker: IAttackerState,
  rangeBracket: RangeBracket,
  c3BenefitApplied: boolean | undefined,
): IToHitModifierDetail {
  const usingC3 =
    c3BenefitApplied === true && attacker.indirectFire?.isIndirect !== true;
  if (!protoSensorRangeBlocked(attacker, rangeBracket, usingC3)) {
    return getRangeModifierForBracket(rangeBracket);
  }
  return {
    name: `Range (${rangeBracket})`,
    value: Infinity,
    source: 'range',
    description: protoSensorRangeBlockReason(rangeBracket) ?? '',
  };
}

function collectBaseAndRangeModifiers({
  attacker,
  rangeBracket,
  range,
  minRange,
  weaponId,
  c3BenefitApplied,
}: IResolvedCalculateToHitInput): IToHitModifierDetail[] {
  const weapon = { id: weaponId, name: attacker.weaponType };
  if (range === 0) {
    const infantry = sameHexInfantryModifiers(attacker, weapon);
    if (infantry) return [createBaseModifier(attacker.gunnery), ...infantry];
  }
  const bracketModifier = rangeModifier(
    attacker,
    rangeBracket,
    c3BenefitApplied,
  );
  const longArm =
    range > 0 ? longArmRangeModifier(attacker, weapon, range) : undefined;
  const modifiers = [
    shotBaseModifier(attacker.gunnery, weapon),
    longArm === undefined
      ? bracketModifier
      : { ...bracketModifier, value: longArm },
  ];

  appendModifier(modifiers, calculateMinimumRangeModifier(range, minRange));
  return modifiers;
}

function collectMovementModifiers({
  attacker,
  target,
  semiGuidedTagContext,
}: IResolvedCalculateToHitInput): IToHitModifierDetail[] {
  const modifiers = [
    calculateAttackerMovementModifier(attacker.movementType, attacker),
  ];
  const targetMovementModifier = calculateTMM(
    target.movementType,
    target.hexesMoved,
    target,
  );
  modifiers.push(targetMovementModifier);
  appendModifier(
    modifiers,
    calculateSemiGuidedTagTargetMovementModifier(
      semiGuidedTagContext,
      targetMovementModifier,
    ),
  );
  appendModifier(
    modifiers,
    calculateTargetEvasionModifier(
      target.isEvading,
      target.prone,
      target.evasionBonus,
    ),
  );
  const skidded = calculateTargetSkiddedModifier(target.skiddedThisTurn);
  const sprinted = usesAerospaceMovement(target)
    ? null
    : calculateTargetSprintedModifier(target.sprintedThisTurn);
  appendModifier(modifiers, skidded);
  appendModifier(modifiers, sprinted);
  if (attacker.firesPrecisionRound) {
    appendModifier(
      modifiers,
      precisionModifier([targetMovementModifier, skidded, sprinted]),
    );
  }
  return modifiers;
}

function collectHeatAndTargetDefenseModifiers({
  rules,
  attacker,
  target,
  range,
  rangeBracket,
}: IResolvedCalculateToHitInput): IToHitModifierDetail[] {
  const modifiers: IToHitModifierDetail[] = [];
  modifiers.push(
    calculateHeatModifier(
      attacker.heat,
      getSomeLikeItHotHeatPenaltyReduction(attacker.abilities ?? []),
    ),
  );

  appendModifier(modifiers, calculateProneModifier(target.prone, range));
  appendModifier(
    modifiers,
    calculateImmobileModifier(
      target.immobile,
      attacker.aimedLocation === 'head',
    ),
  );
  // MegaMek 48fcb2f64, Compute.java:3329-3331.
  if (target.stuck) {
    modifiers.push({
      name: 'Target Stuck',
      value: -2,
      source: 'terrain',
      description: 'Target is stuck in swamp: -2',
    });
  }
  // A shot at a unit in a chain whip grip: its partner is caught in it too
  // (ComputeTargetToHitMods.java:148-167).
  if (target.chainWhipGripped) {
    const value = attacker.chainWhipGripped ? -2 : 1;
    modifiers.push({
      name: 'Chain Whip Grip',
      value,
      source: 'other',
      description: attacker.chainWhipGripped
        ? 'Target is in the same chain whip grip: -2'
        : 'Target is in a chain whip grip: +1',
    });
  }
  // Ground-map combat only. An absent flight state does not prove a landing.
  // MegaMek 48fcb2f64, ComputeTargetToHitMods.java:313-319,
  // SmallCraft.java:157-160, Dropship.java:149-152.
  if (
    target.combatStateKind === 'aero' &&
    target.isAirborne === false &&
    hasSmallCraftUnitType(target)
  ) {
    modifiers.push({
      name: 'Grounded Small Craft',
      value: -1,
      source: 'other',
      description: 'Small Craft is on the ground',
    });
  }
  // MegaMek 48fcb2f64, ComputeToHit.java:129 and ComputeTargetToHitMods.java:321-324.
  if (infantryKind(target) === 'squad' && !infantryKind(attacker)) {
    modifiers.push({
      name: 'Battle Armor Target',
      value: 1,
      source: 'other',
      description: 'Battle Armor is harder for non-infantry attackers to hit',
    });
  }

  appendModifier(
    modifiers,
    calculateStealthArmorModifier(
      target.stealthArmorActive,
      rangeBracket,
      infantryKind(attacker) === 'platoon',
    ),
  );
  if (target.squadConcealment) {
    modifiers.push(
      ...squadConcealmentModifiers(
        target.squadConcealment,
        target.hexesMoved,
        rangeBracket,
        infantryKind(attacker) === 'platoon',
      ),
    );
  }

  // Total Warfare's large target, in shooting
  // (ComputeTargetToHitMods.java:303-311; `isLargeTarget` says which units).
  if (target.largeTarget) {
    modifiers.push({
      name: 'Large Target',
      value: -1,
      source: 'other',
      description: 'Large target: -1',
    });
  }
  // ComputeTargetToHitMods.java:331-334.
  if (target.mountSizeToHit) {
    modifiers.push({
      name: 'Mount Size',
      value: target.mountSizeToHit,
      source: 'other',
      description: `Beast mount size: ${target.mountSizeToHit}`,
    });
  }

  const coverDefense = resolveTargetCoverDefenseModifiers({
    rules,
    partialCover: target.partialCover,
    hullDown: target.hullDown ?? false,
    targetUnitType: target.unitType,
    targetProne: target.prone,
  });
  modifiers.push(...coverDefense.appliedModifiers);
  return modifiers;
}

function getPilotWoundModifier(
  attacker: IAttackerState,
  rules: RangedRules = DEFAULT_HOUSE_RULES,
): IToHitModifierDetail | null {
  if (!attacker.pilotWounds) return null;

  // Abilities give no relief: MegaMek uses Pain Resistance for
  // consciousness/wake-up rolls and ammunition-explosion pilot damage, not
  // ranged to-hit wound relief.
  return calculatePilotWoundModifier(
    attacker.pilotWounds,
    rules.rangedPenaltyPerWound,
  );
}

function collectAttackerConditionModifiers({
  rules,
  attacker,
  target,
  rangeBracket,
  directRangeBracket = rangeBracket,
  weaponId,
}: IResolvedCalculateToHitInput): IToHitModifierDetail[] {
  const modifiers = [
    ...attacker.damageModifiers,
    ...calculateWeaponAccuracyModifiers(attacker, directRangeBracket),
  ];

  appendModifier(modifiers, getPilotWoundModifier(attacker, rules));
  // ComputeAttackerToHitMods.java:157-160.
  if (attacker.pheromoneImpaired)
    modifiers.push({
      name: 'Pheromone impaired',
      value: 1,
      source: 'other',
      description: 'A pheromone cloud took this platoon: +1',
    });
  appendModifier(modifiers, calculateSensorDamageModifier(attacker));
  appendModifier(
    modifiers,
    calculateActuatorDamageModifier(
      weaponId ? attacker.armDamageByWeapon?.[weaponId] : undefined,
    ),
  );
  appendModifier(
    modifiers,
    calculateProtoArmModifier(
      weaponId ? attacker.protoArmCriticalsByWeapon?.[weaponId] : undefined,
    ),
  );
  appendModifier(
    modifiers,
    calculateShieldModifier(
      weaponId ? attacker.shieldToHitByWeapon?.[weaponId] : undefined,
    ),
  );
  // Aiming at an immobile target needs no computer, whose -1 still counts.
  if (attacker.aimedLocation && !target.immobile) {
    modifiers.push(...computerAimModifiers(attacker));
  } else {
    appendModifier(
      modifiers,
      calculateTargetingComputerModifier(
        attacker.targetingComputer === true &&
          targetingComputerAidsShot(attacker, target.isAirborne),
      ),
    );
  }
  appendModifier(
    modifiers,
    calculateAttackerProneModifier(
      attacker.prone ?? false,
      attacker.proneModifier,
    ),
  );
  appendModifier(
    modifiers,
    calculateOutOfControlModifier(attacker.outOfControl),
  );
  modifiers.push(...calculateAircraftSystemModifiers(attacker.aircraftHits));

  return modifiers;
}

function getVehicleChinTurretModifier(
  attacker: IAttackerState,
): IToHitModifierDetail | null {
  const {
    vehicleTurretType,
    vehicleWeaponMountLocation,
    vehicleWeaponIsTurretMounted,
  } = attacker;
  if (
    vehicleTurretType === undefined ||
    vehicleWeaponMountLocation === undefined ||
    vehicleWeaponIsTurretMounted === undefined
  ) {
    return null;
  }

  // Vehicle-only chin-turret pivot penalty. Per archived
  // `tier5-audit-cleanup` Phase C 1.A and the firing-arc-calculation spec
  // ("Vehicle Chin Turret Pivot Penalty"), a ground vehicle that pivots its
  // chin turret during the current turn incurs +1 to-hit on every weapon
  // attack from that turret.
  return calculateChinTurretPivotModifier({
    turretType: vehicleTurretType,
    turretPivotedThisTurn: attacker.vehicleTurretPivotedThisTurn ?? false,
    weaponMountLocation: vehicleWeaponMountLocation,
    weaponIsTurretMounted: vehicleWeaponIsTurretMounted,
  });
}

function collectAttackContextModifiers({
  attacker,
  semiGuidedTagContext,
}: IResolvedCalculateToHitInput): IToHitModifierDetail[] {
  const modifiers: IToHitModifierDetail[] = [];
  const indirectFireModifier = attacker.indirectFire
    ? calculateIndirectFireModifier(attacker.indirectFire)
    : null;
  const semiGuidedContextWithPenalty =
    semiGuidedTagContext === undefined
      ? undefined
      : {
          ...semiGuidedTagContext,
          indirectFirePenalty:
            semiGuidedTagContext.indirectFirePenalty ??
            indirectFireModifier?.value ??
            0,
        };

  appendModifier(
    modifiers,
    calculateSpottingAttackerModifier(attacker.isSpotting),
  );
  appendModifier(
    modifiers,
    attacker.secondaryTarget
      ? calculateSecondaryTargetModifier(attacker.secondaryTarget)
      : null,
  );
  appendModifier(modifiers, indirectFireModifier);
  appendModifier(
    modifiers,
    calculateSemiGuidedTagIndirectFireModifier(semiGuidedContextWithPenalty),
  );
  appendModifier(
    modifiers,
    attacker.calledShot
      ? calculateCalledShotModifier({
          calledShot: attacker.calledShot,
          teammateCalledShot: attacker.teammateCalledShot,
          abilities: attacker.abilities,
          applyLocalAbilityReduction:
            attacker.applyLocalCalledShotAbilityReduction !== false,
        })
      : null,
  );
  appendModifier(modifiers, getVehicleChinTurretModifier(attacker));
  return modifiers;
}

/** What the shooter's range costs in this bracket, with skills and quirks. */
function rangeCost(
  { attacker, target }: IResolvedCalculateToHitInput,
  bracket: RangeBracket,
): number {
  const own = RANGE_MODIFIERS[bracket];
  const quirk = calculateTargetingQuirkModifier(
    attacker.unitQuirks ?? [],
    bracket,
  );
  return calculateAttackerSPAModifiers(attacker, target, bracket, own).reduce(
    (sum, { value }) => sum + value,
    own + (quirk?.value ?? 0),
  );
}

/**
 * Core house rule: under enemy ECM the shot counts half way between its own
 * range and the spotter's, rounded down (CoreRulesC3.getC3RangeModifier).
 */
function jammedC3Modifier(
  input: IResolvedCalculateToHitInput,
): IToHitModifierDetail | null {
  const { c3UnderEcm, directRangeBracket, rangeBracket } = input;
  if (!c3UnderEcm || !directRangeBracket) return null;
  const value = Math.floor(
    (rangeCost(input, directRangeBracket) - rangeCost(input, rangeBracket)) / 2,
  );
  return value === 0
    ? null
    : {
        name: 'C3 Under ECM',
        value,
        source: 'equipment',
        description: `Enemy ECM halves the C3 bonus: ${value > 0 ? '+' : ''}${value}`,
      };
}

function collectSourceBackedModifiers(
  input: IResolvedCalculateToHitInput,
): IToHitModifierDetail[] {
  const { attacker, target, rangeBracket, weaponId } = input;
  const jammed = jammedC3Modifier(input);
  const rangeModValue = RANGE_MODIFIERS[rangeBracket];
  return [
    ...calculateAttackerSPAModifiers(
      attacker,
      target,
      rangeBracket,
      rangeModValue,
    ),
    ...calculateAttackerQuirkModifiers(
      attacker,
      target,
      rangeBracket,
      weaponId,
    ),
    ...(jammed ? [jammed] : []),
  ];
}

export function calculateToHit(...args: CalculateToHitArgs): IToHitCalculation {
  const input = normalizeCalculateToHitInput(args);
  return aggregateModifiers(
    [
      ...collectBaseAndRangeModifiers(input),
      ...collectMovementModifiers(input),
      ...collectHeatAndTargetDefenseModifiers(input),
      ...collectAttackerConditionModifiers(input),
      ...collectAttackContextModifiers(input),
      ...collectSourceBackedModifiers(input),
    ],
    hasGunneryAptitude(input.attacker.abilities),
  );
}
