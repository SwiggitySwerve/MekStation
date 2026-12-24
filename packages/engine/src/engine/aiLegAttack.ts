import type { IAttackEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IWeapon } from '@/simulation/ai/types';
import type { IUnitGameState } from '@/types/gameplay/GameSessionInterfaces';
import type { IHexGrid } from '@/types/gameplay/HexGridInterfaces';
import type { PhysicalAttackType } from '@/utils/gameplay/physicalAttacks';

import { swarmDamage } from '@/utils/gameplay/battlearmor/swarm';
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
 * The melee attacks of a ProtoMech, and those the simulator gives infantry and
 * battle armor; undefined
 * for any other unit, which may choose among its own.
 */
export function smallUnitMeleeTypes(
  unit: IUnitGameState,
): readonly PhysicalAttackType[] | undefined {
  if (unit.combatState?.kind === 'proto') return ['frenzy'];
  return isSmallUnit(unit)
    ? [...gasAttackTypes(unit.abilities), 'leg-attack']
    : undefined;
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
  /** The attacks the caller can order; leg and swarm when left out. */
  readonly attacks?: readonly AntiMekAttack[];
}

type AntiMekChoice = Pick<
  ILegAttackChoice,
  'unit' | 'enemies' | 'piloting' | 'tonnageByUnit' | 'grid'
>;

type AntiMekAttack = 'leg-attack' | 'swarm';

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

function bestWorth(choice: AntiMekChoice, attackType: AntiMekAttack): number {
  return Math.max(
    0,
    ...choice.enemies.map((enemy) => antiMekWorth(choice, enemy, attackType)),
  );
}

/** A squad's two attacks on a unit in its hex, the better one first. */
export function rankAntiMekAttacks(
  choice: AntiMekChoice,
): readonly AntiMekAttack[] {
  return bestWorth(choice, 'swarm') > bestWorth(choice, 'leg-attack')
    ? ['swarm', 'leg-attack']
    : ['leg-attack', 'swarm'];
}

/**
 * Whether the computer's squad holds its fire to attack a 'Mech's legs, or swarm
 * a unit, in the melee phase: the attack is legal now and does more on average than
 * the volley. The volley's chance counts gunnery and how both units moved, which
 * is what fire inside one hex rolls on.
 */
export function prefersLegAttack(choice: ILegAttackChoice): boolean {
  const { attack, enemies, gunnery, unit, weapons } = choice;
  // A squad that leaves the battle gets no melee order (BotPlayer).
  if (unit.isRetreating || unit.isWithdrawing) return false;
  const best = Math.max(
    ...(choice.attacks ?? (['leg-attack', 'swarm'] as const)).map(
      (attackType) => bestWorth(choice, attackType),
    ),
  );
  if (best === 0) return false;
  const target = enemies.find(({ id }) => id === attack?.payload.targetId);
  if (!attack || !target) return true;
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
  return (
    best >
    damage *
      getProbability(
        gunnery + attackerMovementModifier + targetMovementModifier,
      )
  );
}
