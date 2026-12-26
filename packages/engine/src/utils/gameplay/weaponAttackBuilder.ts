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
import type { CalledShot } from '@/types/gameplay/CombatLocationTypes';

import { WeaponCategory } from '@/types/equipment/weapons/interfaces';
import {
  WEAPON_FIRE_MODES,
  type WeaponFireMode,
} from '@/types/gameplay/IndirectFireInterfaces';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { isIndirectFireCapable } from '@/utils/gameplay/indirectFire';
import { logger } from '@/utils/logger';

import {
  getLiveWeaponLegality,
  type LiveWeaponLegalityUnitState,
} from './attackLegality';
import {
  autocannonFireModes,
  autocannonModeLabel,
  fireModeHeat,
} from './autocannonModes';
export { resolveLiveWeaponLegalityRoster } from './criticalWeaponIdentity';
import { itemAt } from '@/utils/indexed';

import {
  popUpMineFireModes,
  popUpMineModeLabel,
} from './battlearmor/popUpMines';
import { heatsAndDamages, isFlamer } from './damage/targetHeat';
import { iNarcFireModes, isINarcBeaconWeapon } from './designatorMarkers';
import { applyDestroyedArtemisFcsToWeapons } from './fireControlLoss';
import { workingMachineGunArray } from './machineGunArrays';
import { loadedWeapon, mmlFireModes } from './mmlRounds';
import { workingRiscPulseModule } from './riscPulseModule';
import { isMissileWeapon } from './specialWeaponMechanics/missileMechanics';
import { effectiveWeaponLocation } from './weaponMountArcProfile';

/**
 * An ammo or rate-of-fire selection can coexist with an indirect trajectory:
 * an MML's long-range missiles asked for along one are an indirect shot.
 */
export function requestedWeaponFireMode(
  weaponId: string,
  plan: Pick<IAttackEvent['payload'], 'weaponModes' | 'indirectWeaponIds'>,
): WeaponFireMode | undefined {
  const mode = plan.weaponModes?.[weaponId];
  const fireMode = WEAPON_FIRE_MODES.find((known) => known === mode);
  const lobbed = plan.indirectWeaponIds?.includes(weaponId);
  if (fireMode && !(lobbed && fireMode === 'LRM')) return fireMode;
  return lobbed ? 'Indirect' : undefined;
}

/** The modes a player picks from; empty when the weapon fires only one way. */
export function weaponFireModes(
  weaponId: string,
  weaponName?: string,
  unit?: LiveWeaponLegalityUnitState,
): readonly WeaponFireMode[] {
  if (isFlamer(weaponId, weaponName))
    return heatsAndDamages(unit, weaponId, weaponName)
      ? []
      : ['Direct', 'Heat'];
  if (workingRiscPulseModule(unit, weaponId)) return ['Direct', 'Pulse'];
  const mines = popUpMineFireModes(weaponId, weaponName, usableAmmo(unit));
  if (mines) return mines;
  const autocannon = autocannonFireModes(
    weaponId,
    weaponName,
    usableAmmo(unit),
  );
  if (autocannon) return autocannon;
  const mml = mmlFireModes(weaponId, weaponName, usableAmmo(unit));
  if (mml) return mml;
  const pods = iNarcFireModes(
    { id: weaponId, name: weaponName },
    usableAmmo(unit),
  );
  if (pods) return pods;
  return isIndirectFireCapable(weaponId, weaponName)
    ? ['Direct', 'Indirect']
    : [];
}

/**
 * What the player reads for a mode of this weapon. `offered` names the modes
 * beside it: next to the LRM mode, an MML's direct shot is its SRM one.
 */
export function fireModeLabel(
  mode: WeaponFireMode,
  weaponId: string,
  weaponName?: string,
  offered?: readonly WeaponFireMode[],
): string {
  if (mode === 'Direct' && isFlamer(weaponId, weaponName)) return 'Damage';
  if (mode === 'Direct' && offered?.includes('LRM')) return 'SRM';
  if (
    mode === 'Direct' &&
    isINarcBeaconWeapon({ id: weaponId, name: weaponName })
  )
    return 'Homing';
  return (
    popUpMineModeLabel(mode, weaponId, weaponName) ??
    autocannonModeLabel(mode, weaponId, weaponName) ??
    mode
  );
}

/**
 * The mode the weapon fires in: the one asked for if it is offered, otherwise
 * the first on offer. That is Direct, or Cluster for an LB-X autocannon with
 * no slugs left.
 */
export function resolveWeaponFireMode(
  weaponId: string,
  requestedMode?: WeaponFireMode,
  weaponName?: string,
  unit?: LiveWeaponLegalityUnitState,
): WeaponFireMode {
  const offered = weaponFireModes(weaponId, weaponName, unit);
  return requestedMode && offered.includes(requestedMode)
    ? requestedMode
    : (offered[0] ?? 'Direct');
}

/** `true` pays the cost alone; a direction also moves the hit. */
function calledShotOf(asked: boolean | CalledShot | undefined) {
  if (!asked) return {};
  return {
    calledShot: true,
    ...(asked !== true && { calledShotDirection: asked }),
  };
}

export interface IWeaponAttackIntentOptions {
  readonly calledShots?: Readonly<Record<string, boolean | CalledShot>>;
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
  const wData = itemAt(
    applyDestroyedArtemisFcsToWeapons(options?.attackerUnit ?? {}, [
      loadedWeapon(
        workingMachineGunArray(mount, unitWeapons, options?.attackerUnit),
        mode,
        usableAmmo(options?.attackerUnit),
      ),
    ]),
    0,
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
    heat: fireModeHeat(wData.heat, mode),
    category: inferWeaponCategory(wData),
    minRange: wData.minRange,
    shortRange: wData.shortRange,
    mediumRange: wData.mediumRange,
    longRange: wData.longRange,
    extremeRange: wData.extremeRange,
    ...(wData.inFlight
      ? { inFlight: true, attackValues: wData.attackValues }
      : {}),
    ...(wData.underWater ? { underWater: wData.underWater } : {}),
    isCluster: false,
    isTorpedo: wData.isTorpedo,
    ...calledShotOf(options?.calledShots?.[weaponId]),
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
