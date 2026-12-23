/**
 * Weapon Attack Builder
 *
 * Translates a weaponId + the unit's simulation-level weapon inventory into
 * the richer `IWeaponAttack` shape consumed by the combat engine. Before
 * this helper landed, three separate call sites in `InteractiveSession.ts`
 * and `GameEngine.phases.ts` duplicated the shape with hardcoded fallbacks
 * (`?? 5`, `?? 3`, `?? 3/6/9`). If the weapon lookup failed, the attack
 * silently fired with Medium-Laser-equivalent stats, masking data bugs and
 * producing wrong combat outcomes.
 *
 * This helper centralizes that translation and makes a missing-weapon lookup
 * observable (console warning) while keeping combat execution resilient
 * (returns null → caller skips the weapon). The hardcoded fallback is gone.
 */

import type { IAttackEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IWeapon } from '@/simulation/ai/types';
import type { IWeaponAttack } from '@/types/gameplay/CombatInterfaces';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { WeaponCategory } from '@/types/equipment/weapons/interfaces';
import { isIndirectFireCapable } from '@/utils/gameplay/indirectFire';
import { logger } from '@/utils/logger';

import {
  getLiveWeaponLegality,
  type LiveWeaponLegalityUnitState,
} from './attackLegality';
export { resolveLiveWeaponLegalityRoster } from './criticalWeaponIdentity';
import { isFlamer } from './damage/targetHeat';
import { applyDestroyedArtemisFcsToWeapons } from './fireControlLoss';
import { workingMachineGunArray } from './machineGunArrays';
import { loadedWeapon } from './mmlRounds';
import { riscPulseShotHeat, workingRiscPulseModule } from './riscPulseModule';
import { isMissileWeapon } from './specialWeaponMechanics/missileMechanics';
import { effectiveWeaponLocation } from './weaponMountArcProfile';

/** An ammo or rate-of-fire selection can coexist with an indirect trajectory. */
export function requestedWeaponFireMode(
  weaponId: string,
  plan: Pick<IAttackEvent['payload'], 'weaponModes' | 'indirectWeaponIds'>,
): WeaponFireMode | undefined {
  const mode = plan.weaponModes?.[weaponId];
  if (
    mode === 'Direct' ||
    mode === 'Indirect' ||
    mode === 'Heat' ||
    mode === 'Pulse'
  )
    return mode;
  return plan.indirectWeaponIds?.includes(weaponId) ? 'Indirect' : undefined;
}

/** The modes a player picks from; empty when the weapon fires only one way. */
export function weaponFireModes(
  weaponId: string,
  weaponName?: string,
  unit?: LiveWeaponLegalityUnitState,
): readonly WeaponFireMode[] {
  if (isFlamer(weaponId, weaponName)) return ['Direct', 'Heat'];
  if (workingRiscPulseModule(unit, weaponId)) return ['Direct', 'Pulse'];
  return isIndirectFireCapable(weaponId, weaponName)
    ? ['Direct', 'Indirect']
    : [];
}

/** A flamer fires for damage or for heat, any other weapon Direct or Indirect. */
export function fireModeLabel(
  mode: WeaponFireMode,
  weaponId: string,
  weaponName?: string,
): string {
  return mode === 'Direct' && isFlamer(weaponId, weaponName) ? 'Damage' : mode;
}

export function resolveWeaponFireMode(
  weaponId: string,
  requestedMode?: WeaponFireMode,
  weaponName?: string,
  unit?: LiveWeaponLegalityUnitState,
): WeaponFireMode {
  return requestedMode &&
    weaponFireModes(weaponId, weaponName, unit).includes(requestedMode)
    ? requestedMode
    : 'Direct';
}

export interface IWeaponAttackIntentOptions {
  readonly calledShots?: Readonly<Record<string, boolean>>;
  readonly teammateCalledShots?: Readonly<Record<string, boolean>>;
  /**
   * Optional live attacker unit state. When provided, `buildWeaponAttack`
   * rejects mounts that are live-destroyed (`componentDamage.weaponsDestroyed`,
   * `destroyedEquipment`), in a destroyed location (`destroyedLocations`), or
   * jammed (`jammedWeapons`) via the shared `attackLegality` owner.
   */
  readonly attackerUnit?: LiveWeaponLegalityUnitState;
}

/**
 * Resolve a single weapon id against the attacker's weapon inventory and
 * produce the combat-facing `IWeaponAttack` shape. Returns `null` when the
 * weapon cannot be resolved, emitting a console warning so the miss is
 * observable in dev/test runs. Callers SHALL filter out nulls.
 *
 * This function does NOT provide hardcoded damage/heat/range fallbacks. If
 * the weapon exists on the unit, its real stats are used; if not, the
 * weapon does not fire.
 */
export function buildWeaponAttack(
  weaponId: string,
  unitWeapons: readonly IWeapon[],
  attackerId?: string,
  weaponModesByWeaponId?: Readonly<Record<string, WeaponFireMode>>,
  options?: IWeaponAttackIntentOptions,
): IWeaponAttack | null {
  const mount = unitWeapons.find((w) => w.id === weaponId);
  if (!mount) {
    logger.warn(
      `[weaponAttackBuilder] Weapon "${weaponId}" not found on unit${
        attackerId ? ` "${attackerId}"` : ''
      } — skipping fire. Check data pipeline: the declared weapon id should always match one entry in the unit's weapons list.`,
    );
    return null;
  }
  const legality = getLiveWeaponLegality(mount, options?.attackerUnit, {
    roster: unitWeapons,
  });
  if (!legality.legal) {
    logger.warn(
      `[weaponAttackBuilder] Weapon "${weaponId}" on unit${
        attackerId ? ` "${attackerId}"` : ''
      } cannot fire (${legality.details}) — skipping fire.`,
    );
    return null;
  }
  const mode = resolveWeaponFireMode(
    mount.id,
    weaponModesByWeaponId?.[mount.id],
    mount.name,
    options?.attackerUnit,
  );
  const [wData] = applyDestroyedArtemisFcsToWeapons(
    options?.attackerUnit ?? {},
    [
      loadedWeapon(
        workingMachineGunArray(mount, unitWeapons, options?.attackerUnit),
        mode,
        options?.attackerUnit?.ammoState,
      ),
    ],
  );
  const guidance = wData.hasArtemisIV
    ? 'artemis-iv'
    : wData.hasPrototypeArtemisIV
      ? 'prototype-artemis-iv'
      : wData.hasArtemisV
        ? 'artemis-v'
        : undefined;
  return {
    weaponId: wData.id,
    ...(guidance ? { guidance } : {}),
    weaponName: wData.name,
    mode,
    mountingArc: wData.mountingArc,
    mountingArcs: wData.mountingArcs,
    location: effectiveWeaponLocation(options?.attackerUnit, wData),
    vehicleMountLocation: wData.vehicleMountLocation,
    vehicleIsTurretMounted: wData.vehicleIsTurretMounted,
    damage: wData.damage,
    heat: riscPulseShotHeat(wData.heat, mode),
    category: inferWeaponCategory(wData),
    minRange: wData.minRange,
    shortRange: wData.shortRange,
    mediumRange: wData.mediumRange,
    longRange: wData.longRange,
    extremeRange: wData.extremeRange,
    isCluster: false,
    isTorpedo: wData.isTorpedo,
    ...(options?.calledShots?.[weaponId] === true ? { calledShot: true } : {}),
    ...(options?.teammateCalledShots?.[weaponId] === true
      ? { teammateCalledShot: true }
      : {}),
  };
}

/**
 * Resolve a batch of weapon ids against a unit's inventory, dropping any
 * unresolved, live-inoperable (destroyed/location-destroyed/jammed), or
 * duplicate weapon instance ids and preserving declaration order for the
 * survivors.
 */
export function buildWeaponAttacks(
  weaponIds: readonly string[],
  unitWeapons: readonly IWeapon[],
  attackerId?: string,
  weaponModesByWeaponId?: Readonly<Record<string, WeaponFireMode>>,
  options?: IWeaponAttackIntentOptions,
): IWeaponAttack[] {
  const resolved: IWeaponAttack[] = [];
  const seenWeaponIds = new Set<string>();
  for (const wId of weaponIds) {
    if (seenWeaponIds.has(wId)) {
      logger.warn(
        `[weaponAttackBuilder] Duplicate weapon "${wId}" on unit${
          attackerId ? ` "${attackerId}"` : ''
        } — skipping duplicate fire.`,
      );
      continue;
    }
    seenWeaponIds.add(wId);
    const built = buildWeaponAttack(
      wId,
      unitWeapons,
      attackerId,
      weaponModesByWeaponId,
      options,
    );
    if (built) resolved.push(built);
  }
  return resolved;
}

/**
 * Known missile identity takes precedence over missing capacity metadata.
 * The remaining legacy fallback treats -1 as ENERGY, ballistic names as
 * BALLISTIC and other names as MISSILE. This is not a complete catalog type.
 *
 * Attack hydration passes this category to Gunnery Specialist, so it affects
 * to-hit modifiers. See weaponAttackBuilder.RULES.md for consumers and limits.
 */
export function inferWeaponCategory(
  weapon: Pick<IWeapon, 'name' | 'ammoPerTon'>,
): WeaponCategory {
  if (isMissileWeapon(weapon.name)) return WeaponCategory.MISSILE;
  if (weapon.ammoPerTon === -1) return WeaponCategory.ENERGY;
  const name = weapon.name.toLowerCase();
  if (
    name.includes('ac') ||
    name.includes('autocannon') ||
    name.includes('machine gun') ||
    name.includes('gauss')
  ) {
    return WeaponCategory.BALLISTIC;
  }
  return WeaponCategory.MISSILE;
}
