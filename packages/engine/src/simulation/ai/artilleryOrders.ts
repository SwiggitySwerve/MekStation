/**
 * Where the computer puts its artillery: on the enemy hex where the shells are
 * worth most, less what they would do to its own side. The player's battle and
 * the simulator both ask here; the order goes through the engine's own check.
 */
import type { IGameState, IHexGrid } from '@/types/gameplay';

import { mayOrderArtillery } from '@/utils/gameplay/artillery/artillerySupport';
import {
  artilleryWeapon,
  shellOfShot,
} from '@/utils/gameplay/artillery/artilleryWeapons';
import { unitsInBlast } from '@/utils/gameplay/artillery/blastDamage';
import { declaredFireForTurn } from '@/utils/gameplay/attackLegality';
import { tracksHeat } from '@/utils/gameplay/damage/plasmaCannon';
import {
  previewHexAttack,
  type IHexAttackOrder,
  type IHexFireLog,
} from '@/utils/gameplay/hexAttack';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';
import { isRepresentedUnitImmobile } from '@/utils/gameplay/unitImmobility';

import type { IWeapon } from './types';

import { heatDissipationForAI } from './AIUnitProjection';

/** A point of damage to its own side costs the computer twice as much. */
const OWN_DAMAGE_WEIGHT = 2;
/** Heat above what the unit sheds that it accepts, short of a to-hit penalty. */
const SPARE_HEAT = 4;

/** What a shell of a later turn is worth on a hex its target can leave. */
const MOVING_TARGET_WEIGHT = 1 / 3;

interface IArtilleryChoice {
  readonly log: IHexFireLog;
  readonly grid: IHexGrid;
  readonly unitId: string;
  readonly weapons: readonly IWeapon[];
  /** The units this side knows of. */
  readonly known: IGameState['units'];
}

/** Heat the unit can still take this turn after the fire it has declared. */
function heatRoom({ log, unitId }: IArtilleryChoice): number {
  const unit = log.currentState.units[unitId];
  if (!unit || !tracksHeat(unit)) return Infinity;
  const declared = [...declaredFireForTurn(log, unitId)]
    .flatMap(({ weaponAttacks }) => weaponAttacks ?? [])
    .reduce((sum, { heat }) => sum + heat, 0);
  return heatDissipationForAI(unit) + SPARE_HEAT - unit.heat - declared;
}

/** The best artillery order of the unit now, or undefined for none. */
export function chooseArtilleryOrder(
  choice: IArtilleryChoice,
): IHexAttackOrder | undefined {
  const { log, grid, unitId, weapons, known } = choice;
  const side = log.currentState.units[unitId]?.side;
  if (!mayOrderArtillery(log, unitId, weapons)) return undefined;
  const room = heatRoom(choice);
  let best: { order: IHexAttackOrder; worth: number } | undefined;
  const seen = new Set<string>();
  for (const enemy of Object.values(known)) {
    const key = coordToKey(enemy.position);
    if (enemy.side === side || seen.has(key)) continue;
    seen.add(key);
    const { weapons: options } = previewHexAttack({
      session: log,
      grid,
      attackerId: unitId,
      hex: enemy.position,
      targetKind: 'artillery',
      unitWeapons: weapons,
    });
    let heat = 0;
    let worth = 0;
    const weaponIds: string[] = [];
    for (const { shot } of options) {
      const shell = shot && artilleryWeapon(shot.weaponId, shot.weaponName);
      if (!shell || heat + shot.heat > room) continue;
      const damage = unitsInBlast(
        known,
        shellOfShot(shell, shot.damage),
        enemy.position,
        grid,
      ).reduce(
        (sum, struck) =>
          known[struck.unitId]?.side === side
            ? sum - struck.damage * OWN_DAMAGE_WEIGHT
            : sum + struck.damage,
        0,
      );
      // A target that can move is seldom still there when the shell lands.
      const waits =
        shot.landsTurn === undefined || isRepresentedUnitImmobile(enemy)
          ? 1
          : MOVING_TARGET_WEIGHT;
      const chance =
        waits * getTwoD6HitProbability(shot.toHitNumber ?? 13, false);
      if (damage <= 0 || chance <= 0) continue;
      heat += shot.heat;
      worth += damage * chance;
      weaponIds.push(shot.weaponId);
    }
    if (weaponIds.length && worth > (best?.worth ?? 0))
      best = {
        worth,
        order: {
          attackerId: unitId,
          hex: enemy.position,
          targetKind: 'artillery',
          weaponIds,
        },
      };
  }
  return best?.order;
}
