import type { IUnitGameState } from '@/types/gameplay';
import type { ISmallUnitWeaponFacts } from '@/types/gameplay/SmallUnitWeaponTypes';

import { platoonLine, sameHexFire } from '../infantry/closeCombat';
import { platoonHitDamage } from '../infantry/platoonFire';
import { hasSPA } from '../spaModifiers/canonicalize';
import { getSurvivingTroopers } from './state';

/**
 * One turn's damage of an attached squad, all to one location: its weapons
 * that are not missiles, body mounted or infantry arms (a squad weapon once per
 * active trooper), two per suit for a myomer booster, one per vibro claw and
 * one per suit for TSM implants (BattleArmor.java:1463-1501,
 * SwarmWeaponAttackHandler.java:65-74). A platoon does its weapons' fire.
 */
export function swarmDamage(unit: IUnitGameState): number {
  // A platoon swarms with its own fire: every trooper hits
  // (InfantryWeaponHandler.java:110-123), with what implants, prosthetics and
  // the beast add in the same hex (:129-244). A weapon that cannot pierce
  // armor does nothing to a 'Mech or vehicle (:270-275, 415).
  if (unit.combatState?.kind === 'platoon') {
    const { damagePerTrooper = 0, survivingTroopers } = unit.combatState.state;
    const line: ISmallUnitWeaponFacts = platoonLine(unit) ?? {
      carriedBy: 'platoon',
    };
    if (line.nonPenetrating || survivingTroopers === 0) return 0;
    return platoonHitDamage(
      damagePerTrooper,
      survivingTroopers,
      sameHexFire(line, unit.abilities ?? [], false),
    );
  }
  if (unit.combatState?.kind !== 'squad') return 0;
  const squad = unit.combatState.state;
  const active = getSurvivingTroopers(squad);
  if (active === 0) return 0;
  const { perTrooper = 0, flat = 0 } = squad.swarmDamage ?? {};
  const perSuit =
    (squad.hasMyomerBooster ? 2 : 0) +
    (hasSPA(unit.abilities ?? [], 'tsm_implant') ? 1 : 0);
  return (
    perTrooper * active +
    flat +
    squad.vibroClawCount +
    perSuit * squad.squadSize
  );
}
