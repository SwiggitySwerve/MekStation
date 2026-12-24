import type { IAttackEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IWeapon } from '@/simulation/ai/types';
import type { IUnitGameState } from '@/types/gameplay/GameSessionInterfaces';
import type { IHexGrid } from '@/types/gameplay/HexGridInterfaces';

import { getEligiblePhysicalAttacks } from '@/utils/gameplay/physicalAttacks';
import { physicalAttackCircumstances } from '@/utils/gameplay/physicalAttacks/circumstances';
import { averageSmallUnitDamage } from '@/utils/gameplay/smallUnitFire';
import { getProbability } from '@/utils/gameplay/toHit/aggregation';

import { buildEnginePhysicalContext } from './InteractiveSession.physicalAttackContext';

/** Points of damage the computer counts for a critical roll in a leg. */
const CRITICAL_ROLL_WORTH = 4;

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

/**
 * Whether the computer's squad holds its fire to attack a 'Mech's legs in the
 * melee phase: the attack is legal now and does more on average than the
 * volley. The volley's chance counts gunnery and how both units moved, which
 * is what fire inside one hex rolls on.
 */
export function prefersLegAttack(choice: ILegAttackChoice): boolean {
  const { attack, enemies, grid, gunnery, unit, weapons } = choice;
  // A squad that leaves the battle gets no melee order (BotPlayer).
  if (unit.isRetreating || unit.isWithdrawing) return false;
  const best = Math.max(
    0,
    ...enemies.map((target) => legAttackWorth(choice, target)),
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

  /** Average damage of a leg attack on `enemy`; 0 when the rules refuse it. */
  function legAttackWorth(
    { piloting, tonnageByUnit }: ILegAttackChoice,
    enemy: IUnitGameState,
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
    }).find(({ attackType }) => attackType === 'leg-attack');
    if (!option?.toHit.allowed) return 0;
    return (
      getProbability(option.toHit.finalToHit) *
      (option.damage.targetDamage + CRITICAL_ROLL_WORTH)
    );
  }
}
