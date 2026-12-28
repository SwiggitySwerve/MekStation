/**
 * What a hit by or on a small unit is worth: fire of a platoon or a squad, and
 * any weapon's fire at a platoon. The rules are in `infantry/platoonFire.ts`,
 * `battlearmor/squadFire.ts` and `infantry/platoonDamage.ts`; this file picks
 * between them for battles, the simulator and the previews alike.
 */
import type { IAmmoSlotState, IUnitGameState } from '@/types/gameplay';
import type { ISmallUnitWeaponFacts } from '@/types/gameplay/SmallUnitWeaponTypes';

import { RangeBracket } from '@/types/gameplay/HexGridInterfaces';

import type { D6Roller } from './diceTypes';

import {
  isPopUpMineLauncher,
  POP_UP_MINE_DAMAGE,
} from './battlearmor/popUpMines';
import { resolveSquadWeaponHits } from './battlearmor/squadFire';
import { getSurvivingTroopers } from './battlearmor/state';
import {
  machineGunArraySize,
  mechMortarShells,
} from './clusterWeapons/missileRack';
import { impDisabledTroopers } from './damage/improvedMagneticPulse';
import { damageAtRange } from './damage/rangeDamage';
import { damagePastHalvingArmor } from './damage/specialArmor';
import { fireResistantDamage } from './damage/targetHeat';
import { isFragmentationBin } from './fragmentation';
import { sameHexFire } from './infantry/closeCombat';
import {
  platoonCasualties,
  platoonDamagePoints,
} from './infantry/platoonDamage';
import { resolvePlatoonFire, rollClusterHits } from './infantry/platoonFire';
import {
  InfantryDamageClass,
  infantryDamageClassFor,
} from './infantry/weaponDamageClass';
import { isTandemChargeBin } from './tandemCharge';

type Combatant = Pick<
  IUnitGameState,
  'abilities' | 'airConditions' | 'combatState' | 'impHits' | 'impHitsLastTurn'
>;

/** A target, with the armor that previews count if it halves a hit. */
type Struck = Combatant &
  Partial<Pick<IUnitGameState, 'armor' | 'armorTypeByLocation' | 'structure'>>;

interface ISmallUnitShot {
  readonly attacker: Combatant;
  readonly target: Struck;
  readonly facts: ISmallUnitWeaponFacts | undefined;
  /** `damage` is the whole salvo of a launcher and one shot of a gun. */
  readonly weapon: {
    readonly id: string;
    readonly name: string;
    readonly damage: number;
    readonly shortRange?: number;
    readonly mediumRange?: number;
  };
  /** The bin the shot draws from, where the weapon has one. */
  readonly round?: IAmmoSlotState | null;
  readonly shotsFired: number;
  readonly clusterRound: boolean;
  readonly distance: number;
  /** A building next door: nothing misses. */
  readonly everyShotHits?: boolean;
  readonly d6Roller: D6Roller;
}

/**
 * Troopers of a platoon or squad that can fire; 0 for any other unit. Improved
 * Magnetic Pulse warheads disable a squad's troopers one each
 * (BattleArmor.java:927-937).
 */
export function troopersAlive(unit: Combatant): number {
  const { combatState } = unit;
  if (combatState?.kind === 'platoon')
    return combatState.state.survivingTroopers;
  return combatState?.kind === 'squad'
    ? Math.max(
        0,
        getSurvivingTroopers(combatState.state) - impDisabledTroopers(unit),
      )
    : 0;
}

/**
 * Damage groups of a hit, each with its own location. On a platoon a group is
 * the points before open terrain and armor (`gameSessionSmallUnitResolution`).
 * Undefined when neither side needs these rules, or for a field gun or a
 * marking weapon, which fire as on any other unit. Fragmentation missiles are
 * settled here for every target: nothing of them needs a cluster roll or AMS.
 */
export function smallUnitDamageGroups(
  shot: ISmallUnitShot,
): readonly number[] | undefined {
  const { attacker, target, facts, d6Roller } = shot;
  const platoon =
    target.combatState?.kind === 'platoon'
      ? target.combatState.state
      : undefined;

  if (facts?.damagePerTrooper !== undefined) {
    const { groups } = resolvePlatoonFire({
      survivingTroopers: troopersAlive(attacker),
      damagePerTrooper: facts.damagePerTrooper,
      targetIsPlatoon: platoon !== undefined,
      targetIsMechanized: platoon?.mechanized ?? false,
      burst: facts.burst ?? false,
      everyShotHits: shot.everyShotHits,
      ...(shot.distance === 0 && {
        sameHex: sameHexFire(
          facts,
          attacker.abilities ?? [],
          platoon !== undefined,
        ),
      }),
      d6Roller,
    });
    return groups.length > 0 ? groups : [0];
  }

  const resisted = fireResistantDamage(shot.weapon, target, facts);
  if (resisted !== undefined) return [resisted];

  // Each mine that goes off strikes for itself; one alone always does
  // (PopUpMineLauncherHandler.java:75-104).
  if (isPopUpMineLauncher(shot.weapon.id, shot.weapon.name)) {
    const { shotsFired } = shot;
    const hits =
      shotsFired === 1 || shot.everyShotHits
        ? shotsFired
        : rollClusterHits(shotsFired, d6Roller).hits;
    return Array.from({ length: hits }, () => POP_UP_MINE_DAMAGE);
  }

  if (
    facts?.damagePerHit &&
    facts.carriedBy !== 'platoon' &&
    facts.carriedBy !== 'fieldGun'
  ) {
    const { groups } = resolveSquadWeaponHits({
      activeTroopers: troopersAlive(attacker),
      carriedBy: facts.carriedBy,
      isMissile: facts.isMissile ?? false,
      rackSize: facts.rackSize,
      // VariableSpeedPulseLaserWeaponHandler.java:68: the range counts here too.
      damagePerHit: damageAtRange(
        shot.weapon.name,
        facts.damagePerHit,
        shot.distance,
      ),
      targetIsPlatoon: platoon !== undefined,
      everyShotHits: shot.everyShotHits,
      d6Roller,
    });
    if (groups.length === 0) return [0];
    return platoon
      ? groups.map((damage) => pointsOnPlatoon(shot, damage, platoon))
      : groups;
  }

  if (isFragmentationBin(shot.round)) return [platoon ? shot.weapon.damage : 0];
  if (!platoon || shot.weapon.damage <= 0) return undefined;
  return [pointsOnPlatoon(shot, shot.weapon.damage * shot.shotsFired, platoon)];
}

/**
 * What a hit does on average, for previews and the computer player: undefined
 * where `smallUnitDamageGroups` is. Against a platoon it counts the troopers
 * lost in open ground, or in a building that takes `absorption` of each hit.
 */
export function averageSmallUnitDamage(
  shot: Omit<ISmallUnitShot, 'd6Roller'>,
  absorption = 0,
): number | undefined {
  const groups = smallUnitDamageGroups({
    ...shot,
    d6Roller: () => 3.5,
  })?.map((damage) => Math.max(0, damage - absorption));
  if (!groups) return undefined;
  const { combatState } = shot.target;
  if (combatState?.kind !== 'platoon') {
    const pastArmor = damagePastHalvingArmor(
      shot.target,
      shot.weapon,
      shot.round,
      shot.facts,
    );
    return groups.reduce(
      (sum, damage) => sum + (pastArmor?.(damage) ?? damage),
      0,
    );
  }
  const { damageDivisor, survivingTroopers } = combatState.state;
  return Math.min(
    survivingTroopers,
    groups.reduce(
      (sum, points) =>
        sum +
        platoonCasualties({
          points,
          inOpen: absorption === 0,
          damageDivisor,
          areaEffect: false,
          air: { unit: shot.target, d6Roller: () => 3.5 },
        }),
      0,
    ),
  );
}

/** Points one hit of a weapon other than small arms does to a platoon. */
function pointsOnPlatoon(
  {
    weapon,
    round,
    clusterRound,
    shotsFired,
    distance,
    d6Roller,
  }: ISmallUnitShot,
  damage: number,
  { mechanized }: { readonly mechanized: boolean },
): number {
  const damageClass = infantryDamageClassFor({
    weaponId: weapon.id,
    // An array is named after its guns: `Machine Gun Array (3)`.
    weaponName: weapon.name.replace(/\s*\(\d+\)$/, ''),
    mode: clusterRound ? 'cluster' : shotsFired > 1 ? 'double' : undefined,
  });
  const points = platoonDamagePoints({
    // A mortar counts its shells, not their damage (MekMortarHandler.java:121-128).
    // A tandem-charge missile counts one point (`calcDamagePerHit`).
    damage:
      mechMortarShells(weapon.id, weapon.name) || isTandemChargeBin(round)
        ? damage / 2
        : damage,
    damageClass,
    mechanized,
    attackerIsConventionalInfantry: false,
    burstMultiplier: machineGunArraySize(weapon.id, weapon.name),
    rangeBracket:
      distance <= (weapon.shortRange ?? 0)
        ? RangeBracket.Short
        : distance <= (weapon.mediumRange ?? 0)
          ? RangeBracket.Medium
          : RangeBracket.Long,
    d6Roller,
  });
  return damageClass === InfantryDamageClass.AreaEffect ? points * 2 : points;
}
