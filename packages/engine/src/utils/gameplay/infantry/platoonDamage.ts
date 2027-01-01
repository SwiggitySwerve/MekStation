/**
 * What an attack does to a conventional infantry platoon: the weapon's damage
 * is turned into damage points, the points into troopers killed. One point
 * that survives the doublings and the armor divisor kills one trooper.
 *
 * Java references are to MegaMek at the pinned 48fcb2f64.
 */

import type { IUnitGameState } from '../../../types/gameplay';

import { RangeBracket } from '../../../types/gameplay/HexGridInterfaces';
import { TerrainType } from '../../../types/gameplay/TerrainTypeDefinitions';
import { type D6Roller } from '../diceTypes';
import { airTooThin } from '../thinAir';
import { InfantryDamageClass } from './weaponDamageClass';

/** One hit on a platoon, before terrain and armor. */
export interface IPlatoonDamageInput {
  /**
   * The weapon's damage for this shot. For missiles it is the whole salvo, as
   * if every missile hit: rack size, or twice the rack size for SRMs and
   * Streak SRMs (handlers/srm/SRMHandler.java:68-70,
   * handlers/StreakHandler.java:82-84). For Ultra, Rotary and rapid-fire
   * autocannon it is every shot fired. Burst and plasma cannon rows ignore it.
   */
  readonly damage: number;
  readonly damageClass: InfantryDamageClass;
  /** The target is a mechanized platoon. */
  readonly mechanized: boolean;
  /** The attacker is itself a conventional infantry platoon. */
  readonly attackerIsConventionalInfantry: boolean;
  readonly d6Roller: D6Roller;
  /** Linked guns of a machine gun array: it multiplies the burst dice. */
  readonly burstMultiplier?: number;
  /** Range of the shot; only variable speed pulse lasers read it. */
  readonly rangeBracket?: RangeBracket;
}

/** Number of d6 each burst row rolls (Compute.java:6937-6999). */
const BURST_DICE: Partial<Record<InfantryDamageClass, number>> = {
  [InfantryDamageClass.Burst1D6]: 1,
  [InfantryDamageClass.Burst2D6]: 2,
  [InfantryDamageClass.Burst3D6]: 3,
  [InfantryDamageClass.Burst4D6]: 4,
  [InfantryDamageClass.Burst6D6]: 6,
};

/** Add up `count` d6 from the roller. */
export function rollDice(count: number, d6Roller: D6Roller): number {
  let total = 0;
  for (let die = 0; die < count; die++) total += d6Roller();
  return total;
}

/**
 * A table result against a mechanized platoon hit by something other than
 * infantry: burst fire is halved (rounded down), everything else doubled
 * (Compute.java:7024-7029).
 */
function againstMechanized(
  points: number,
  burst: boolean,
  mechanized: boolean,
): number {
  if (!mechanized) return points;
  return burst ? Math.floor(points / 2) : points * 2;
}

/**
 * Damage points of one hit on a platoon.
 *
 * Conventional infantry attackers skip the table: their damage counts point
 * for point (handlers/WeaponHandler.java:1929-1930 gives them the
 * infantry-origin class; InfantryWeaponHandler.java:378-384 passes the lump on
 * unchanged). Area-effect damage is returned as it is, because
 * `platoonCasualties` does its doubling. The plasma weapons roll their own
 * dice and ignore the mechanized rule.
 */
export function platoonDamagePoints(input: IPlatoonDamageInput): number {
  const { damage, damageClass, mechanized, d6Roller } = input;
  if (input.attackerIsConventionalInfantry) return Math.ceil(damage);

  const table = (row: number, burst = false): number =>
    againstMechanized(Math.ceil(row), burst, mechanized);
  const dice = BURST_DICE[damageClass];
  if (dice !== undefined) {
    return table(rollDice(dice * (input.burstMultiplier ?? 1), d6Roller), true);
  }

  switch (damageClass) {
    case InfantryDamageClass.BurstHalfD6:
      return table(d6Roller() / 2, true);
    case InfantryDamageClass.ClusterBallistic:
      return table(damage / 10 + 1);
    case InfantryDamageClass.Pulse:
      return table(damage / 10 + 2);
    case InfantryDamageClass.ClusterMissile:
      return table(damage / 5);
    case InfantryDamageClass.VariableSpeedPulse:
      // Added after the mechanized doubling; long range (or none given) is +1.
      return (
        table(damage / 10) +
        (input.rangeBracket === RangeBracket.Short
          ? 3
          : input.rangeBracket === RangeBracket.Medium
            ? 2
            : 1)
      );
    case InfantryDamageClass.PlasmaRifle:
      return Math.ceil(damage) + rollDice(2, d6Roller);
    case InfantryDamageClass.PlasmaCannon:
      return rollDice(3, d6Roller);
    case InfantryDamageClass.AreaEffect:
      return Math.ceil(damage);
    default:
      return table(damage / 10);
  }
}

/** Terrain that keeps a platoon from counting as in the open. */
const SHELTER: ReadonlySet<string> = new Set<string>([
  TerrainType.LightWoods,
  TerrainType.HeavyWoods,
  TerrainType.Jungle,
  TerrainType.Rough,
  TerrainType.Rubble,
  TerrainType.Swamp,
  TerrainType.Building,
  TerrainType.Trench,
]);

/**
 * Whether a platoon in this hex counts as in the open (ServerHelper.java:
 * 97-122). A trench is its fortified hex. Urban guerrillas are also sheltered
 * on pavement and road. MegaMek also excepts fuel tank hexes and fully dug-in
 * platoons, neither of which a battle here can represent.
 */
export function isPlatoonInOpen({
  terrainTypes,
  abilities,
}: {
  readonly terrainTypes: readonly string[];
  readonly abilities: readonly string[];
}): boolean {
  const urbanGuerrilla = abilities.includes('urban_guerrilla');
  return !terrainTypes.some(
    (terrain) =>
      SHELTER.has(terrain) ||
      (urbanGuerrilla &&
        (terrain === TerrainType.Pavement || terrain === TerrainType.Road)),
  );
}

/** The air a platoon stands in when it is hit. */
export interface IPlatoonAir {
  readonly unit: Pick<IUnitGameState, 'airConditions'>;
  /** A gas attack: poisonous or caustic air adds nothing to it. */
  readonly gas?: boolean;
  readonly d6Roller: D6Roller;
}

/**
 * Air too thin to breathe doubles a hit, and so does poisonous air; caustic air
 * adds a die (TWDamageManager.java:2453-2475, 2537-2551).
 */
function withAir(damage: number, { unit, gas, d6Roller }: IPlatoonAir): number {
  const thin = airTooThin(unit) ? damage * 2 : damage;
  const kind = gas ? undefined : unit.airConditions?.taintKind;
  if (kind === 'poison') return thin * 2;
  return kind === 'caustic' ? thin + d6Roller() : thin;
}

/**
 * Troopers killed by damage points: doubled for area effect, doubled again in
 * the open and by the air, then divided by the platoon's damage divisor and
 * rounded up (TWDamageManager.java:2511-2561). The result is not capped at the
 * number of troopers left.
 */
export function platoonCasualties({
  points,
  inOpen,
  damageDivisor,
  areaEffect,
  air,
}: {
  readonly points: number;
  readonly inOpen: boolean;
  readonly damageDivisor: number;
  readonly areaEffect: boolean;
  readonly air: IPlatoonAir;
}): number {
  if (points <= 0) return 0;
  const doubled = points * (areaEffect ? 2 : 1) * (inOpen ? 2 : 1);
  return Math.ceil(withAir(doubled, air) / damageDivisor);
}
