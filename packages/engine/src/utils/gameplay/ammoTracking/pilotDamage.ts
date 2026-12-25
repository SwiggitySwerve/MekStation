import { hasSPA } from '@/utils/gameplay/spaModifiers/canonicalize';

import type { CASEProtectionLevel } from './types';

import { explosionsAreCapped } from './cappedExplosions';

const BATTLEMECH_AMMO_EXPLOSION_PILOT_DAMAGE = 2;

interface IResolveBattleMechAmmoExplosionPilotDamageOptions {
  readonly totalDamage: number;
  readonly pilotAbilities?: readonly string[];
  readonly caseProtection?: CASEProtectionLevel;
  readonly advancedCasePilotDamage?: boolean;
  /** The battle's rules: capped explosions wound once (CoreRulesPilot.java:188). */
  readonly optionalRules?: readonly string[];
}

function hasSourceBackedIronMan(abilities: readonly string[]): boolean {
  return abilities.includes('iron_man') || abilities.includes('iron-man');
}

function hasSourceBackedPainResistance(abilities: readonly string[]): boolean {
  return (
    abilities.includes('pain_resistance') ||
    abilities.includes('pain-resistance')
  );
}

/**
 * Pilot hits from an explosion inside a BattleMech: two whether or not CASE or
 * CASE II contains the damage, less one for Iron Man or Pain Resistance, none
 * with an artificial pain shunt. MegaMek 48fcb2f64 TWRulesPilot.java:56-58 and
 * TWGameManager.java:24662-24694. CASE only matters under the optional
 * `case_pilot_damage` rule, off by default (GameOptions.java:253).
 */
export function resolveBattleMechAmmoExplosionPilotDamage(
  options: IResolveBattleMechAmmoExplosionPilotDamageOptions,
): number {
  if (options.totalDamage <= 0) {
    return 0;
  }

  const pilotAbilities = options.pilotAbilities ?? [];
  if (hasSPA(pilotAbilities, 'artificial_pain_shunt')) {
    return 0;
  }

  const reduced =
    explosionsAreCapped(options.optionalRules) ||
    (options.advancedCasePilotDamage === true &&
      options.caseProtection !== undefined &&
      options.caseProtection !== 'none');
  let damage = reduced ? 1 : BATTLEMECH_AMMO_EXPLOSION_PILOT_DAMAGE;
  if (
    hasSourceBackedPainResistance(pilotAbilities) ||
    hasSourceBackedIronMan(pilotAbilities)
  ) {
    damage -= 1;
  }

  return Math.max(0, damage);
}

/**
 * Pilot hits from a gun that explodes inside an aircraft: one, none with Iron
 * Man, Pain Resistance or an artificial pain shunt (MegaMek 48fcb2f64
 * TWGameManager.java:24640-24662).
 */
export function resolveAircraftExplosionPilotDamage(
  pilotAbilities: readonly string[] = [],
): number {
  return hasSPA(pilotAbilities, 'artificial_pain_shunt') ||
    hasSourceBackedPainResistance(pilotAbilities) ||
    hasSourceBackedIronMan(pilotAbilities)
    ? 0
    : 1;
}
