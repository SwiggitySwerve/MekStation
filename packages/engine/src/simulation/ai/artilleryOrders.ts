/**
 * Where the computer puts its artillery: on the enemy hex where the shells are
 * worth most, less what they would do to its own side. The player's battle and
 * the simulator both ask here; the order goes through the engine's own check.
 */
import type { IGameState, IHexGrid, IUnitGameState } from '@/types/gameplay';

import { mayOrderArtillery } from '@/utils/gameplay/artillery/artillerySupport';
import {
  artilleryWeapon,
  shellOfShot,
} from '@/utils/gameplay/artillery/artilleryWeapons';
import { unitsInBlast } from '@/utils/gameplay/artillery/blastDamage';
import { flakAt } from '@/utils/gameplay/artillery/flak';
import { hasHomingRounds } from '@/utils/gameplay/artillery/homing';
import { declaredAttacksForTurn } from '@/utils/gameplay/attackLegality';
import { tracksHeat } from '@/utils/gameplay/damage/plasmaCannon';
import {
  previewHexAttack,
  type IHexAttackOrder,
  type IHexFireLog,
} from '@/utils/gameplay/hexAttack';
import {
  declaredMovementHeatForUnit,
  movementHeatWaits,
  standUpTryHeat,
} from '@/utils/gameplay/movement/declaredHeat';
import { unitAltitudeLevels } from '@/utils/gameplay/physicalAttacks/elevation';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';
import { isRepresentedUnitImmobile } from '@/utils/gameplay/unitImmobility';

import type { IWeapon } from './types';

import { markChances } from './AITagMarks';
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
  /** Every unit's weapons, to tell the TAG shots its side has declared. */
  readonly weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
  /** The units this side knows of. */
  readonly known: IGameState['units'];
}

/** What a mark of this turn says about one when a round lands later. */
const LATER_MARK_WEIGHT = 1 / 2;

/** Heat the unit can still take this turn after its move and the fire it has declared. */
function heatRoom({ log, unitId }: IArtilleryChoice): number {
  const unit = log.currentState.units[unitId];
  if (!unit || !tracksHeat(unit)) return Infinity;
  const declared = [...declaredAttacksForTurn(log, unitId)]
    .flatMap(({ weaponAttacks }) => weaponAttacks ?? [])
    .reduce((sum, { heat }) => sum + heat, 0);
  const { currentState } = log;
  const turnEvents = log.events.filter(
    ({ turn }) => turn === currentState.turn,
  );
  const moved = movementHeatWaits(currentState)
    ? (declaredMovementHeatForUnit(turnEvents, unitId) ?? 0)
    : 0;
  const made = moved + standUpTryHeat(turnEvents, unit) + declared;
  return heatDissipationForAI(unit) + SPARE_HEAT - unit.heat - made;
}

/** What the unit's shells are worth on this enemy's hex or, for `flak`, on the
 * enemy in the air over it, and the order. */
function weighOrder(
  { log, grid, unitId, weapons, known }: IArtilleryChoice,
  enemy: IUnitGameState,
  room: number,
  {
    mark,
    flak,
  }: {
    /** The odds of a mark on this enemy, for homing rounds. */
    readonly mark?: number;
    readonly flak?: true;
  } = {},
): { readonly order: IHexAttackOrder; readonly worth: number } | undefined {
  const side = log.currentState.units[unitId]?.side;
  const homing = mark !== undefined && { homing: true as const };
  const target = {
    attackerId: unitId,
    hex: enemy.position,
    targetKind: 'artillery' as const,
    ...homing,
    ...(flak && { flakTargetId: enemy.id }),
  };
  const { weapons: options } = previewHexAttack({
    session: log,
    grid,
    ...target,
    unitWeapons: weapons,
  });
  let heat = 0;
  let worth = 0;
  const weaponIds: string[] = [];
  for (const { shot } of options) {
    const shell = shot && artilleryWeapon(shot.weaponId, shot.weaponName);
    if (!shell || heat + shot.heat > room) continue;
    const later = shot.landsTurn !== undefined;
    const damage = homing
      ? shot.damage
      : unitsInBlast(
          known,
          shellOfShot(shell, shot.damage),
          enemy.position,
          grid,
          flak && flakAt(enemy),
        ).reduce(
          (sum, struck) =>
            known[struck.unitId]?.side === side
              ? sum - struck.damage * OWN_DAMAGE_WEIGHT
              : sum + struck.damage,
          0,
        );
    const there = homing
      ? mark * (later ? LATER_MARK_WEIGHT : 1)
      : // A target that can move is seldom still there when the shell lands.
        later && !isRepresentedUnitImmobile(enemy)
        ? MOVING_TARGET_WEIGHT
        : 1;
    const chance =
      there * getTwoD6HitProbability(shot.toHitNumber ?? 13, false);
    if (damage <= 0 || chance <= 0) continue;
    heat += shot.heat;
    worth += damage * chance;
    weaponIds.push(shot.weaponId);
  }
  return weaponIds.length
    ? { worth, order: { ...target, weaponIds } }
    : undefined;
}

/** The best artillery order of the unit now, or undefined for none. */
export function chooseArtilleryOrder(
  choice: IArtilleryChoice,
): IHexAttackOrder | undefined {
  const { log, unitId, weapons, known } = choice;
  const unit = log.currentState.units[unitId];
  if (!unit || !mayOrderArtillery(log, unitId, weapons)) return undefined;
  const room = heatRoom(choice);
  const marks = hasHomingRounds(unit.ammoState)
    ? markChances(log, unit.side, choice.weaponsByUnit)
    : undefined;
  return Object.values(known)
    .filter(({ side }) => side !== unit.side)
    .flatMap((enemy) => {
      const mark = marks?.get(enemy.id);
      return [
        weighOrder(choice, enemy, room),
        ...(mark ? [weighOrder(choice, enemy, room, { mark })] : []),
        ...(unitAltitudeLevels(enemy) > 0
          ? [weighOrder(choice, enemy, room, { flak: true })]
          : []),
      ];
    })
    .reduce<ReturnType<typeof weighOrder>>(
      (best, next) => (next && next.worth > (best?.worth ?? 0) ? next : best),
      undefined,
    )?.order;
}
