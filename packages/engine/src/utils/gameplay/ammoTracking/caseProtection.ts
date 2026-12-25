import type {
  CombatLocation,
  ILocationDamage,
  IUnitGameState,
} from '@/types/gameplay';

import {
  getFrontCombatLocation,
  getTransferCombatLocation,
} from '@/types/gameplay';

import type { LostThisPhase } from '../criticalHitResolution/phaseLosses';
import type { CriticalSlotManifest } from '../criticalHitResolution/types';
import type { IResolveDamageResult, IUnitDamageState } from '../damage/types';
import type { D6Roller } from '../diceTypes';
import type { CASEProtectionLevel } from './types';

import { buildDefaultComponentDamageState } from '../componentDamage';
import { getRearArmorLocation } from '../damage/helpers';
import { resolveInternalDamage } from '../damage/resolve';
import { structureReach } from '../damage/structureTypes';
import { roll2d6 } from '../hitLocation';
import { criticalSlotsNow } from '../weaponExplosion';
import { cappedExplosionDamage, explosionsAreCapped } from './cappedExplosions';

const CASE_II_STRUCTURE_DAMAGE = 1;
const CASE_II_NO_CRITICALS_TARGET = 8;
/** CoreRulesExplosions.java:84. */
const CASE_CAPPED_ARMOR_LOSS = 10;

export function caseProtectionForLocation(
  unit: Pick<IUnitGameState, 'caseProtection'>,
  location: string,
): CASEProtectionLevel {
  return unit.caseProtection?.[location] ?? 'none';
}

/** The armor each location started with; only CASE II ever asks for it. */
export function startingArmorForCaseII(
  caseProtection: IUnitGameState['caseProtection'],
  armor: IUnitGameState['armor'] | undefined,
): Pick<IUnitGameState, 'startingArmor'> {
  return armor && Object.values(caseProtection ?? {}).includes('case_ii')
    ? { startingArmor: { ...armor } }
    : {};
}

/**
 * CASE II armor loss, TWRulesExplosions.java:89-117: a torso loses rear armor
 * up to the damage; a head, arm or leg loses front armor up to the damage and
 * no more than half its original armor, rounded up.
 */
function caseIIArmorLoss(
  state: IUnitDamageState,
  location: CombatLocation,
  damage: number,
  startingArmor: number | undefined,
): number {
  if (rearArmorOf(location)) return damage;
  const original = startingArmor ?? state.armor[location] ?? 0;
  return Math.min(damage, Math.ceil(original / 2));
}

function rearArmorOf(location: CombatLocation) {
  return getRearArmorLocation(`${location}_rear` as CombatLocation);
}

/** Blow armor off from inside: a torso's rear armor, else the location's own. */
function blowOffArmor(
  state: IUnitDamageState,
  location: CombatLocation,
  damage: number,
): { state: IUnitDamageState; locationDamages: ILocationDamage[] } {
  const torso = rearArmorOf(location);
  const current = torso ? state.rearArmor[torso] : (state.armor[location] ?? 0);
  const lost = Math.min(damage, current);
  if (lost <= 0) return { state, locationDamages: [] };

  const armorLocation = torso
    ? (`${location}_rear` as CombatLocation)
    : location;
  const armorRemaining = current - lost;
  return {
    state: {
      ...state,
      armor: { ...state.armor, [armorLocation]: armorRemaining },
      rearArmor: torso
        ? { ...state.rearArmor, [torso]: armorRemaining }
        : state.rearArmor,
    },
    locationDamages: [
      {
        location: armorLocation,
        damage: lost,
        armorDamage: lost,
        structureDamage: 0,
        armorRemaining,
        structureRemaining: state.structure[location] ?? 0,
        destroyed: false,
        transferredDamage: 0,
      },
    ],
  };
}

/**
 * Damage of an explosion inside a BattleMech: it ignores armor and hits the
 * structure, which rolls for criticals when it survives. MegaMek 48fcb2f64:
 * - No CASE: the excess transfers (TWDamageManager.java:1177-1190).
 * - CASE: the excess is lost once the location is destroyed; no armor is lost
 *   (TWDamageManager.java:1165-1176).
 * - CASE II: armor is blown off for the damage less one, one point reaches the
 *   structure, and 2d6 of 8 or more prevents criticals
 *   (TWRulesExplosions.java:75-135).
 *
 * Under the house rule in `cappedExplosions.ts` the structure takes no more
 * than the cap. In a location that survives, the rest blows out armor: all of
 * it, or 10 points with CASE (CoreRulesExplosions.java:57-111). In one that is
 * lost, what is left of the cap goes inward, where the next location's own
 * protection caps it again. CASE II stays as above.
 */
export function resolveExplosionDamage(options: {
  readonly unit: IUnitGameState;
  readonly damageState: IUnitDamageState;
  readonly location: string;
  readonly totalDamage: number;
  readonly d6Roller: D6Roller;
  /** The runner keeps manifests beside the unit; sessions keep them on it. */
  readonly manifest?: CriticalSlotManifest;
  readonly optionalRules?: readonly string[];
  /** False for a blast that rolls no criticals of its own. */
  readonly rollCriticals?: boolean;
  readonly lostThisPhase?: LostThisPhase;
}): IResolveDamageResult {
  const { d6Roller, totalDamage, unit } = options;
  const location = getFrontCombatLocation(options.location as CombatLocation);
  const caseProtection = caseProtectionForLocation(unit, location);
  const structure = Math.max(0, options.damageState.structure[location] ?? 0);
  // More than this goes on to the next location, or is lost to CASE.
  const reach = structureReach(
    options.damageState.structureTypeByLocation?.[location],
    structure,
  );
  const caseII = caseProtection === 'case_ii' && totalDamage > 0;
  const capped = explosionsAreCapped(options.optionalRules);
  const contained = caseII
    ? CASE_II_STRUCTURE_DAMAGE
    : capped
      ? cappedExplosionDamage(totalDamage, caseProtection)
      : totalDamage;

  let armorLoss = 0;
  if (caseII) {
    armorLoss = caseIIArmorLoss(
      options.damageState,
      location,
      totalDamage - contained,
      unit.startingArmor?.[location],
    );
  } else if (totalDamage > contained && structure > contained) {
    armorLoss =
      caseProtection === 'case'
        ? Math.min(totalDamage - contained, CASE_CAPPED_ARMOR_LOSS)
        : Infinity;
  }
  const blowOff = blowOffArmor(options.damageState, location, armorLoss);
  const criticalsPrevented =
    caseII && roll2d6(d6Roller).total >= CASE_II_NO_CRITICALS_TARGET;

  // What goes inward under the cap is resolved below, one location at a time.
  const next =
    capped && caseProtection === 'none' && contained > reach
      ? getTransferCombatLocation(location)
      : null;
  const resolved = resolveInternalDamage(
    {
      ...blowOff.state,
      criticalContext: {
        unitId: unit.id,
        manifest: criticalSlotsNow(unit, options.manifest),
        componentDamage:
          unit.componentDamage ?? buildDefaultComponentDamageState(),
        optionalRules: options.optionalRules,
        gyroType: unit.gyroType,
        lostThisPhase: options.lostThisPhase,
      },
    },
    location,
    caseProtection === 'none' && !next ? contained : Math.min(contained, reach),
    d6Roller,
    {
      applyHeadPilotDamage: false,
      rollCriticalHits: !criticalsPrevented && options.rollCriticals !== false,
    },
  );
  const own: IResolveDamageResult = {
    ...resolved,
    result: {
      ...resolved.result,
      locationDamages: [
        ...blowOff.locationDamages,
        ...resolved.result.locationDamages,
      ],
    },
  };
  if (!next || resolved.result.unitDestroyed) return own;

  const carried = contained - reach;
  return followedInward(
    own,
    { damage: contained, carried, next },
    resolveExplosionDamage({
      ...options,
      unit: {
        ...unit,
        componentDamage: resolved.componentDamage ?? unit.componentDamage,
      },
      damageState: resolved.state,
      manifest: resolved.manifest ?? options.manifest,
      location: next,
      totalDamage: carried,
    }),
  );
}

/** One explosion's result over the location it began in and those behind it. */
function followedInward(
  outer: IResolveDamageResult,
  transfer: {
    readonly damage: number;
    readonly carried: number;
    readonly next: CombatLocation;
  },
  inner: IResolveDamageResult,
): IResolveDamageResult {
  return {
    ...inner,
    componentDamage: inner.componentDamage ?? outer.componentDamage,
    manifest: inner.manifest ?? outer.manifest,
    criticalEvents: [
      ...(outer.criticalEvents ?? []),
      ...(inner.criticalEvents ?? []),
    ],
    neuralFeedbackPilotDamage: [
      ...(outer.neuralFeedbackPilotDamage ?? []),
      ...(inner.neuralFeedbackPilotDamage ?? []),
    ],
    eiFeedbackPilotDamage:
      inner.eiFeedbackPilotDamage ?? outer.eiFeedbackPilotDamage,
    result: {
      ...inner.result,
      criticalHits: [
        ...outer.result.criticalHits,
        ...inner.result.criticalHits,
      ],
      locationDamages: [
        ...outer.result.locationDamages.map((hit) => ({
          ...hit,
          damage: transfer.damage,
          transferredDamage: transfer.carried,
          transferLocation: transfer.next,
        })),
        ...inner.result.locationDamages,
      ],
    },
  };
}
