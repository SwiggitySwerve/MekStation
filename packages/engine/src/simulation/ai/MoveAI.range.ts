import type { IHexCoordinate } from '@/types/gameplay';

import { buildDefaultComponentDamageState } from '@/utils/gameplay/componentDamage';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { hasPilotingAptitude } from '@/utils/gameplay/naturalAptitude';
import {
  calculateKickDamage,
  calculateKickToHit,
  type IPhysicalAttackInput,
} from '@/utils/gameplay/physicalAttacks';
import { isMekCoverUnitType } from '@/utils/gameplay/terrainCover';
import { getProbability } from '@/utils/gameplay/toHit/aggregation';

import type { IAIUnitState } from './types';

import { maximumWeaponRange } from './AILoadedWeapon';
import { estimateAIAttackToHit } from './AITargetToHitEstimate';
import { damageAgainst } from './AIWeaponDamage';
import { weaponsInReach } from './AttackAIWeaponSelection';

/** What the computer player assumes for its kicks when none is recorded. */
const DEFAULT_TONNAGE = 65;
const DEFAULT_PILOTING = 5;

/** Pull towards the nearest enemy, per hex, where the guns do equally well. */
const CLOSING_WEIGHT = 10;

/** Expected damage of a kick at a standing target. */
function expectedKickDamage(unit: IAIUnitState): number {
  if (unit.isRetreating || !isMekCoverUnitType(unit.unitType)) return 0;
  const kick: IPhysicalAttackInput = {
    attackType: 'kick',
    attackerTonnage:
      unit.estimatedShotContext?.terrainUnit.tonnage ?? DEFAULT_TONNAGE,
    pilotingSkill: unit.piloting ?? DEFAULT_PILOTING,
    componentDamage: buildDefaultComponentDamageState(),
    heat: unit.heat,
  };
  return (
    calculateKickDamage(kick) *
    getProbability(
      calculateKickToHit(kick).finalToHit,
      hasPilotingAptitude(unit.abilities),
    )
  );
}

/** Expected damage of the weapons that can fire, from where the unit stands. */
function expectedWeaponDamage(
  unit: IAIUnitState,
  enemy: IAIUnitState,
  distance: number,
): number {
  let damage = 0;
  for (const weapon of weaponsInReach(unit, distance)) {
    damage +=
      damageAgainst(weapon, enemy) *
      estimateAIAttackToHit(unit, enemy, { weapon }).probability2d6;
  }
  return damage;
}

/**
 * What one unit can do to its enemies at each distance: weapons in their range
 * brackets and inside their minimum range, plus a kick when adjacent.
 * Each distance is worked out once per movement choice.
 */
export class RangeEstimates {
  private readonly byEnemy = new Map<string, number[]>();
  private readonly kick: number;
  private readonly reach: number;

  constructor(private readonly unit: IAIUnitState) {
    this.kick = expectedKickDamage(unit);
    this.reach = Math.max(
      1,
      ...unit.weapons.map((weapon) => maximumWeaponRange(unit, weapon)),
    );
  }

  /** Expected damage at distance 0, 1, 2 and so on up to the longest range. */
  private damageByDistance(enemy: IAIUnitState): number[] {
    let damage = this.byEnemy.get(enemy.unitId);
    if (!damage) {
      const { q, r } = enemy.position;
      damage = Array.from(
        { length: this.reach + 1 },
        (_, distance) =>
          expectedWeaponDamage(
            { ...this.unit, position: { q, r: r + distance } },
            enemy,
            distance,
          ) + (distance === 1 ? this.kick : 0),
      );
      this.byEnemy.set(enemy.unitId, damage);
    }
    return damage;
  }

  /**
   * Up to 300 for a hex from which the unit does the most it can to one of
   * the enemies. Each hex to the nearest enemy costs a little, so a unit that
   * is out of range, or equally well off, keeps closing. A unit that can do no
   * damage at all closes as before. The enemy's own hex is no nearer than the
   * one beside it for a unit that cannot fire there.
   */
  score(destination: IHexCoordinate, enemies: readonly IAIUnitState[]): number {
    let nearest = Infinity;
    let here = 0;
    let most = 0;
    for (const enemy of enemies) {
      const distance = hexDistance(destination, enemy.position);
      const damage = this.damageByDistance(enemy);
      nearest = Math.min(
        nearest,
        distance === 0 && damage[0] === 0 ? 1 : distance,
      );
      here = Math.max(here, damage[distance] ?? 0);
      most = Math.max(most, ...damage);
    }
    if (most === 0) return -100 * nearest;
    return (300 * here) / most - CLOSING_WEIGHT * nearest;
  }
}
