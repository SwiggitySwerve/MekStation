import type { IAttackEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IWeapon } from '@/simulation/ai/types';
import type { IUnitGameState } from '@/types/gameplay/GameSessionInterfaces';
import type { IHexGrid } from '@/types/gameplay/HexGridInterfaces';
import type { PhysicalAttackType } from '@/utils/gameplay/physicalAttacks';

import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import { swarmDamage } from '@/utils/gameplay/battlearmor/swarmDamage';
import { isSmallUnit } from '@/utils/gameplay/infantry/identity';
import { getEligiblePhysicalAttacks } from '@/utils/gameplay/physicalAttacks';
import { physicalAttackCircumstances } from '@/utils/gameplay/physicalAttacks/circumstances';
import { gasAttackTypes } from '@/utils/gameplay/physicalAttacks/gasAttack';
import { averageSmallUnitDamage } from '@/utils/gameplay/smallUnitFire';
import { getProbability } from '@/utils/gameplay/toHit/aggregation';

import { buildEnginePhysicalContext } from './InteractiveSession.physicalAttackContext';

/** Points of damage the computer counts for a critical roll. */
const CRITICAL_ROLL_WORTH = 4;

/**
 * The melee attacks of a ProtoMech, and what infantry and battle armor may do
 * in the melee phase; undefined for any other unit, which may choose among its
 * own. The attacks of infantry and battle armor on a 'Mech belong to the weapon
 * phase.
 */
export function smallUnitMeleeTypes(
  unit: IUnitGameState,
): readonly PhysicalAttackType[] | undefined {
  if (unit.combatState?.kind === 'proto') return ['frenzy'];
  return isSmallUnit(unit) ? gasAttackTypes(unit.abilities) : undefined;
}

interface ILegAttackChoice {
  readonly unit: IUnitGameState;
  /** The other side's units as the computer knows them. */
  readonly enemies: readonly IUnitGameState[];
  /** The volley the computer would fire instead. */
  readonly attack: IAttackEvent | null;
  readonly weapons: readonly IWeapon[];
  readonly gunnery: number;
  readonly piloting: number | undefined;
  readonly tonnageByUnit?: ReadonlyMap<string, number>;
  readonly grid?: IHexGrid;
}

type AntiMekChoice = Pick<
  ILegAttackChoice,
  'unit' | 'enemies' | 'piloting' | 'tonnageByUnit' | 'grid'
>;

export interface IAntiMekOrder {
  readonly targetId: string;
  readonly attackType: AntiMekAttack | 'stop-swarm';
}

type AntiMekAttack = 'leg-attack' | 'swarm';

/**
 * Whom a swarming squad of the computer's lets go: its host when it is leaving
 * the battle or does no damage (Princess.java:1844-1850; 1884 and 2019-2034).
 * Null while it holds on.
 */
export function letGoOrder(unit: IUnitGameState): IAntiMekOrder | null {
  const hostId = swarmHostId(unit);
  return hostId !== undefined &&
    (unit.isWithdrawing || unit.isRetreating || swarmDamage(unit) === 0)
    ? { targetId: hostId, attackType: 'stop-swarm' }
    : null;
}

/** Average worth of one attack on `enemy`; 0 when the rules refuse it. */
function antiMekWorth(
  { unit, grid, piloting, tonnageByUnit }: AntiMekChoice,
  enemy: IUnitGameState,
  attackType: AntiMekAttack,
): number {
  const context = buildEnginePhysicalContext({
    unit,
    grid,
    target: enemy,
    attackerTonnage: tonnageByUnit?.get(unit.id),
    pilotingSkill: piloting,
  });
  const option = getEligiblePhysicalAttacks(unit, enemy, {
    ...context,
    attackerPilotingSkill: context.pilotingSkill,
    targetTonnage: tonnageByUnit?.get(enemy.id),
  }).find((candidate) => candidate.attackType === attackType);
  if (!option?.toHit.allowed) return 0;
  const damage =
    attackType === 'swarm'
      ? // One turn of swarm damage; what later turns add is not counted.
        // Only a squad's swarm brings a critical roll with it.
        swarmDamage(unit) +
        (unit.combatState?.kind === 'squad' ? CRITICAL_ROLL_WORTH : 0)
      : option.damage.targetDamage + CRITICAL_ROLL_WORTH;
  return getProbability(option.toHit.finalToHit) * damage;
}

/**
 * The attack on a 'Mech's legs, or the swarm, that the computer's squad makes
 * instead of its volley, or null when it keeps to its weapons: the attack is
 * legal now and does more on average than the volley. The volley's chance
 * counts gunnery and how both units moved, which is what fire inside one hex
 * rolls on.
 */
export function chooseAntiMekOrder(
  choice: ILegAttackChoice,
): IAntiMekOrder | null {
  const { attack, enemies, gunnery, unit, weapons } = choice;
  // A squad that leaves the battle gets no melee order (BotPlayer).
  if (unit.isRetreating || unit.isWithdrawing) return null;
  let best = 0;
  let order: IAntiMekOrder | null = null;
  for (const attackType of ['leg-attack', 'swarm'] as const) {
    for (const enemy of enemies) {
      const worth = antiMekWorth(choice, enemy, attackType);
      if (worth <= best) continue;
      best = worth;
      order = { targetId: enemy.id, attackType };
    }
  }
  if (!order) return null;
  const target = enemies.find(({ id }) => id === attack?.payload.targetId);
  if (!attack || !target) return order;
  const { attackerMovementModifier = 0, targetMovementModifier = 0 } =
    physicalAttackCircumstances(unit, target);
  const damage = weapons
    .filter(({ id }) => attack.payload.weapons.includes(id))
    .reduce(
      (sum, weapon) =>
        sum +
        (averageSmallUnitDamage({
          attacker: unit,
          target,
          facts: weapon.smallUnit ?? unit.smallUnitWeaponsById?.[weapon.id],
          weapon,
          shotsFired: 1,
          clusterRound: false,
          distance: 0,
        }) ?? weapon.damage),
      0,
    );
  const volley =
    damage *
    getProbability(gunnery + attackerMovementModifier + targetMovementModifier);
  return best > volley ? order : null;
}
