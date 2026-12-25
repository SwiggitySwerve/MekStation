import type { IHexCoordinate, IHexGrid } from '@/types/gameplay';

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
import {
  waterOver,
  waterShotBlockedReason,
} from '@/utils/gameplay/underwaterAttacks';
import {
  gunsWithMountsBelow,
  mountsBelow,
} from '@/utils/gameplay/underwaterGuns';

import type { IAIUnitState, IWeapon } from './types';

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
  waterStops: (weapon: IWeapon) => boolean,
): number {
  let damage = 0;
  for (const weapon of weaponsInReach(unit, distance)) {
    if (waterStops(weapon)) continue;
    damage +=
      damageAgainst(weapon, enemy) *
      estimateAIAttackToHit(unit, enemy, { weapon }).probability2d6;
  }
  return damage;
}

/**
 * What one unit can do to its enemies at each distance: weapons in their range
 * brackets and inside their minimum range, plus a kick when adjacent.
 * Each distance is worked out once per movement choice, and once more for the
 * water a move may end in: MegaMek's bot counts on no gun that is silent there
 * and on no target the water keeps from it (UnderwaterFire.java).
 */
export class RangeEstimates {
  private readonly byEnemy = new Map<string, number[]>();
  private readonly kick: number;
  private readonly reach: number;
  private readonly inWater = new Map<string, RangeEstimates>();

  constructor(
    private readonly unit: IAIUnitState,
    private readonly grid?: IHexGrid,
    private readonly over: ReturnType<typeof waterOver> = 'dry',
    /** The same on land, which a move into the water is measured by. */
    private readonly onLand?: RangeEstimates,
  ) {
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
      const waterStops = this.stoppedByWater(enemy);
      damage = Array.from(
        { length: this.reach + 1 },
        (_, distance) =>
          expectedWeaponDamage(
            { ...this.unit, position: { q, r: r + distance } },
            enemy,
            distance,
            waterStops,
          ) + (distance === 1 ? this.kick : 0),
      );
      this.byEnemy.set(enemy.unitId, damage);
    }
    return damage;
  }

  private stoppedByWater(enemy: IAIUnitState): (weapon: IWeapon) => boolean {
    const { grid, over } = this;
    const unit = this.unit.estimatedShotContext?.unit;
    const target = enemy.estimatedShotContext?.unit;
    if (!grid || !target) return () => false;
    const shooter = { unit, over };
    const aim = { unit: target, over: waterOver(grid, enemy.position, target) };
    return (weapon) =>
      waterShotBlockedReason(weapon, shooter, aim) !== undefined;
  }

  /** The estimates for a move that ends there, with its guns under water. */
  endingAt(destination: IHexCoordinate, jumped: boolean): RangeEstimates {
    const { grid } = this;
    const unit = this.unit.estimatedShotContext?.unit;
    if (!grid || !unit) return this;
    const over = waterOver(grid, destination, unit);
    if (over === 'dry') return this;
    const below = mountsBelow(grid, unit, destination, jumped);
    const key = `${over}/${below}`;
    let estimates = this.inWater.get(key);
    if (!estimates) {
      estimates = new RangeEstimates(
        {
          ...this.unit,
          weapons: gunsWithMountsBelow(this.unit.weapons, below, unit),
        },
        grid,
        over,
        this,
      );
      this.inWater.set(key, estimates);
    }
    return estimates;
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
      most = Math.max(
        most,
        ...damage,
        ...(this.onLand?.damageByDistance(enemy) ?? []),
      );
    }
    if (most === 0) return -100 * nearest;
    return (300 * here) / most - CLOSING_WEIGHT * nearest;
  }
}
