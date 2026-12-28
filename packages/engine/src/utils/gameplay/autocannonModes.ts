/**
 * How an Ultra, Rotary or LB-X autocannon may be fired (MegaMek 48fcb2f64a1b):
 * an Ultra once or twice and a Rotary one to six times a turn
 * (UACWeapon.java:66, RACWeapon.java:66-68), an LB-X with a slug or a cluster
 * round. One owner for a player's battle, the simulator and the computer
 * player. A single shot and a slug are the `Direct` mode.
 *
 * A plain autocannon has no rapid fire: that is a TacOps option, off by
 * default (GameOptions.java:222).
 */
import type { IUnitGameState } from '@/types/gameplay';
import type { IWeaponFiringModes } from '@/types/gameplay/CombatWeaponTypes';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { findAvailableAmmoBin, lbxRoundType } from './ammoTracking/state';
import { riscPulseShotHeat } from './riscPulseModule';
import { weaponTypeText } from './weaponTypeText';

type AmmoState = IUnitGameState['ammoState'];

const BURST_SHOTS: Partial<Record<WeaponFireMode, number>> = {
  Burst2: 2,
  Burst3: 3,
  Burst4: 4,
  Burst5: 5,
  Burst6: 6,
};

const AUTOCANNON =
  /auto[\s-]?cannon|\b(?:u|r|l|g|hv)?ac(?:\b|\d)|\blb[\s-]?\d*[\s-]?x/i;
const ULTRA = /\bultra[\s-]?(?:ac|autocannon)|(?:^|-)uac-?\d/i;
const ROTARY = /\brotary[\s-]?(?:ac|autocannon)|(?:^|-)rac-?\d/i;
const LBX = /\blb[\s-]?(\d+)-?x\b|\blb-?x[\s-]?ac[\s-]?(\d+)/i;

/** An autocannon of any kind (MegaMek's ACWeapon), not a ship's naval one. */
export function isAutocannon(id: string, name?: string): boolean {
  const text = weaponTypeText(id, name);
  return AUTOCANNON.test(text) && !/naval/i.test(text);
}

export function isUltraAutocannon(id: string, name?: string): boolean {
  return ULTRA.test(weaponTypeText(id, name));
}

export function isRotaryAutocannon(id: string, name?: string): boolean {
  return ROTARY.test(weaponTypeText(id, name));
}

/**
 * A Clan prototype Ultra (CLPrototypeUACWeapon.java, sizes 2, 10 and 20),
 * such as the Enfield END-6J-EC's. A battle names its mount like any Ultra, so
 * the catalog id in the mount id tells them apart.
 */
export function isClanPrototypeUltra(id: string): boolean {
  return /(?:^|-)prototype-ultra-autocannon-(?:2|10|20)(?:-\d+)?$/.test(id);
}

/** The size of an LB-X autocannon; undefined for another weapon. */
export function lbxRack(id: string, name?: string): number | undefined {
  const match = LBX.exec(weaponTypeText(id, name));
  return match ? Number(match[1] ?? match[2]) : undefined;
}

/**
 * The ammunition an LB-X shot takes: a slug is never fired from a bin of
 * cluster rounds, nor the other way round. A (THB) gun takes (THB) rounds only
 * (AmmoType.java, AC_LBX_THB). Undefined for another weapon.
 */
export function lbxAmmunition(
  id: string,
  name: string | undefined,
  mode: WeaponFireMode | undefined,
): string | undefined {
  const rack = lbxRack(id, name);
  if (rack === undefined) return undefined;
  const round = lbxRoundType(rack, mode === 'Cluster' ? 'cluster' : 'slug');
  return /thb/i.test(weaponTypeText(id, name)) ? `${round}-thb` : round;
}

/**
 * The modes of such a gun; undefined for another weapon. An LB-X offers the
 * rounds it has left, and both when there are none or no bin is known.
 */
export function autocannonFireModes(
  id: string,
  name: string | undefined,
  ammoState?: AmmoState,
): readonly WeaponFireMode[] | undefined {
  if (isRotaryAutocannon(id, name))
    return ['Direct', 'Burst2', 'Burst3', 'Burst4', 'Burst5', 'Burst6'];
  if (isUltraAutocannon(id, name)) return ['Direct', 'Burst2'];
  const both: readonly WeaponFireMode[] = ['Direct', 'Cluster'];
  const loaded = both.filter((mode) => {
    const round = lbxAmmunition(id, name, mode);
    return round && findAvailableAmmoBin(ammoState ?? {}, round, id);
  });
  if (loaded.length) return loaded;
  return lbxRack(id, name) === undefined ? undefined : both;
}

/** Shots a weapon in this mode fires: one, unless the mode is a burst. */
export function shotsOfMode(mode: string | undefined): number {
  return BURST_SHOTS[mode as WeaponFireMode] ?? 1;
}

/**
 * The heat of a shot of a weapon that lists `heat`: every shot of the mode
 * heats, one that had no round left included (WeaponMounted.java:143-195).
 */
export function fireModeHeat(
  heat: number,
  mode: WeaponFireMode | undefined,
): number {
  return riscPulseShotHeat(heat * shotsOfMode(mode), mode);
}

/** "Slug" and "3 Shots"; undefined for a mode of another weapon. */
export function autocannonModeLabel(
  mode: WeaponFireMode,
  id: string,
  name?: string,
): string | undefined {
  if (lbxRack(id, name) !== undefined)
    return mode === 'Direct' ? 'Slug' : undefined;
  if (!isUltraAutocannon(id, name) && !isRotaryAutocannon(id, name))
    return undefined;
  const shots = shotsOfMode(mode);
  return shots === 1 ? '1 Shot' : `${shots} Shots`;
}

/**
 * The attack roll that jams the gun, or anything lower; 0 when it cannot jam.
 * A single shot never jams. A Rotary jams more easily the faster it fires
 * (RACHandler.java:122-129), an Ultra only on a 2 (UltraWeaponHandler.java:
 * 164-168). The attack that jams the gun still resolves. A Clan prototype
 * Ultra is lost on a 3 (PrototypeCLUltraWeaponHandler.java:77-84), and that
 * attack misses.
 */
export function autocannonJamThreshold(
  id: string,
  name: string | undefined,
  shotsFired: number,
): number {
  if (shotsFired <= 1) return 0;
  if (isUltraAutocannon(id, name)) return isClanPrototypeUltra(id) ? 3 : 2;
  if (!isRotaryAutocannon(id, name)) return 0;
  if (shotsFired <= 3) return 2;
  return shotsFired >= 6 ? 4 : 3;
}

/**
 * The same modes with what each one costs, for the simulator and the computer
 * player. `damage` counts every shot; the cluster table decides how many hit.
 */
export function autocannonFiringModes(weapon: {
  readonly id: string;
  readonly name: string;
  readonly damage: number;
  readonly heat: number;
}): IWeaponFiringModes | undefined {
  const { damage, heat, id, name } = weapon;
  const modes = autocannonFireModes(id, name);
  return (
    modes && {
      kind: lbxRack(id, name) === undefined ? 'rate-of-fire' : 'cluster-slug',
      defaultModeId: 'Direct',
      modes: modes.map((mode) => {
        const ammoWeaponType = lbxAmmunition(id, name, mode);
        return {
          id: mode,
          damage: damage * shotsOfMode(mode),
          heat: fireModeHeat(heat, mode),
          shotsPerTurn: shotsOfMode(mode),
          ...(ammoWeaponType ? { ammoWeaponType } : {}),
        };
      }),
    }
  );
}
