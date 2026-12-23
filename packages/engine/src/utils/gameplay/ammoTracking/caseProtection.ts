import type {
  CombatLocation,
  ILocationDamage,
  IUnitGameState,
} from '@/types/gameplay';

import { getFrontCombatLocation } from '@/types/gameplay';

import type { CriticalSlotManifest } from '../criticalHitResolution/types';
import type { IResolveDamageResult, IUnitDamageState } from '../damage/types';
import type { D6Roller } from '../diceTypes';
import type { CASEProtectionLevel } from './types';

import { buildDefaultComponentDamageState } from '../componentDamage';
import { buildDefaultCriticalSlotManifest } from '../criticalHitResolution/manifest';
import { getRearArmorLocation } from '../damage/helpers';
import { resolveInternalDamage } from '../damage/resolve';
import { roll2d6 } from '../hitLocation';
import { getPrototypeCriticalHitModifier } from '../quirkModifiers';

const CASE_II_STRUCTURE_DAMAGE = 1;
const CASE_II_NO_CRITICALS_TARGET = 8;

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
function blowOffCaseIIArmor(
  state: IUnitDamageState,
  location: CombatLocation,
  damage: number,
  startingArmor: number | undefined,
): { state: IUnitDamageState; locationDamages: ILocationDamage[] } {
  const torso = getRearArmorLocation(`${location}_rear` as CombatLocation);
  const current = torso ? state.rearArmor[torso] : (state.armor[location] ?? 0);
  const cap = torso ? Infinity : Math.ceil((startingArmor ?? current) / 2);
  const lost = Math.min(damage, cap, current);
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
}): IResolveDamageResult {
  const { d6Roller, totalDamage, unit } = options;
  const location = getFrontCombatLocation(options.location as CombatLocation);
  const caseProtection = caseProtectionForLocation(unit, location);
  const structure = Math.max(0, options.damageState.structure[location] ?? 0);
  const caseII = caseProtection === 'case_ii' && totalDamage > 0;

  const blowOff = caseII
    ? blowOffCaseIIArmor(
        options.damageState,
        location,
        totalDamage - CASE_II_STRUCTURE_DAMAGE,
        unit.startingArmor?.[location],
      )
    : { state: options.damageState, locationDamages: [] };
  const criticalsPrevented =
    caseII && roll2d6(d6Roller).total >= CASE_II_NO_CRITICALS_TARGET;

  const contained = caseII ? CASE_II_STRUCTURE_DAMAGE : totalDamage;
  const resolved = resolveInternalDamage(
    {
      ...blowOff.state,
      criticalContext: {
        unitId: unit.id,
        manifest:
          options.manifest ??
          unit.criticalSlotManifest ??
          buildDefaultCriticalSlotManifest(),
        componentDamage:
          unit.componentDamage ?? buildDefaultComponentDamageState(),
        criticalHitModifier: getPrototypeCriticalHitModifier(
          unit.unitQuirks,
          unit.unitType,
        ),
        optionalRules: options.optionalRules,
      },
    },
    location,
    caseProtection === 'none' ? contained : Math.min(contained, structure),
    d6Roller,
    {
      applyHeadPilotDamage: false,
      rollCriticalHits: !criticalsPrevented && options.rollCriticals !== false,
    },
  );
  return {
    ...resolved,
    result: {
      ...resolved.result,
      locationDamages: [
        ...blowOff.locationDamages,
        ...resolved.result.locationDamages,
      ],
    },
  };
}
