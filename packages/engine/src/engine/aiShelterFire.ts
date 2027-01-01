/**
 * When the computer shoots at a building instead of a unit: infantry inside
 * loses more to the share of the attack that reaches it, and to the collapse
 * the attack brings nearer, than the volley the computer would fire otherwise
 * does (`buildingOccupants.RULES.md`). Next door
 * a 'Mech also strikes it, for the same reason.
 */
import type { IAttackEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IAIPlayer } from '@/simulation/ai/IAIPlayer';
import type { IAIUnitState, IWeapon } from '@/simulation/ai/types';
import type {
  IGameSession,
  IGameState,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type {
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay/HexGridInterfaces';

import {
  holdsTorso,
  type ITurnPlan,
  turnPlanOf,
  turnToBestVolley,
} from '@/simulation/ai/AttackAI.twist';
import { findAvailableAmmoBin } from '@/utils/gameplay/ammoTracking/state';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { withArmsFlipped } from '@/utils/gameplay/armFlip';
import {
  averageCollapseHarm,
  averageHarmInside,
} from '@/utils/gameplay/buildingCollapse';
import { averageBurnInside } from '@/utils/gameplay/buildingInfernos';
import { standingBuildingOf } from '@/utils/gameplay/buildingShelter';
import { averageBlows } from '@/utils/gameplay/buildingStrike';
import { clusterRackSize } from '@/utils/gameplay/clusterWeapons';
import { expectedClusterHitsForSize } from '@/utils/gameplay/damage/expectedDamage';
import { damageAtRange } from '@/utils/gameplay/damage/rangeDamage';
import { isFragmentationBin } from '@/utils/gameplay/fragmentation';
import {
  declareHexAttack,
  drawHexShotAmmo,
  drawsInfernos,
  type IHexAttackOrder,
  type IHexFireLog,
  previewHexAttack,
} from '@/utils/gameplay/hexAttack';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';
import { hexTargetAllShotsHit } from '@/utils/gameplay/hexTarget';
import { hasGunneryAptitude } from '@/utils/gameplay/naturalAptitude';
import { effectiveSessionGrid } from '@/utils/gameplay/sessionTerrain';
import { averageSmallUnitDamage } from '@/utils/gameplay/smallUnitFire';
import { getProbability } from '@/utils/gameplay/toHit/aggregation';

import { withPlannedShotOrders } from './aiAttackDeclaration';

interface IShelterFireChoice {
  readonly session: IHexFireLog;
  readonly grid: IHexGrid | undefined;
  readonly unit: IUnitGameState;
  readonly weapons: readonly IWeapon[];
  /** The firing unit and the other side's, as the computer knows them. */
  readonly shooter: IAIUnitState;
  readonly enemies: readonly IAIUnitState[];
  readonly botPlayer: IAIPlayer;
  /** The volley the computer would fire instead. */
  readonly attack: IAttackEvent | null;
}

/** What a hit of the weapon does to the building on average. */
function damageToBuilding(
  unit: IUnitGameState,
  weapon: IWeapon,
  distance: number,
  allShotsHit: boolean,
): number {
  const { id, name } = weapon;
  const damage = damageAtRange(name, weapon.damage, distance);
  const small = averageSmallUnitDamage({
    attacker: unit,
    target: {},
    facts: unit.smallUnitWeaponsById?.[id],
    weapon: { ...weapon, damage },
    shotsFired: 1,
    clusterRound: false,
    distance,
    everyShotHits: allShotsHit,
  });
  if (small !== undefined) return small;
  if (
    isFragmentationBin(findAvailableAmmoBin(usableAmmo(unit) ?? {}, name, id))
  )
    return 0;
  const rack = allShotsHit ? undefined : clusterRackSize(id, name, distance);
  return rack === undefined
    ? damage
    : (damage * expectedClusterHitsForSize(rack, 0)) / rack;
}

/** The other side's infantry in a building that still stands, by hex. */
export function infantryInBuildings(
  { units }: IGameState,
  enemies: readonly IAIUnitState[],
  board: IHexGrid,
): ReadonlyMap<string, readonly IUnitGameState[]> {
  const byHex = new Map<string, IUnitGameState[]>();
  for (const { unitId } of enemies) {
    const enemy = units[unitId];
    const kind = enemy?.combatState?.kind;
    if (!enemy || (kind !== 'platoon' && kind !== 'squad')) continue;
    const key = coordToKey(enemy.position);
    if (!standingBuildingOf(board.hexes.get(key)?.terrain)) continue;
    byHex.set(key, [...(byHex.get(key) ?? []), enemy]);
  }
  return byHex;
}

/** The firing unit as the battle would see it after the turns of `aimed`. */
function withTurnsOf(
  unit: IUnitGameState,
  {
    armsFlipped,
    frontTurretFacing,
    mountFacings,
    secondaryFacing,
  }: IAIUnitState,
): IUnitGameState {
  const flipped =
    armsFlipped && !unit.armsFlipped ? withArmsFlipped(unit, true) : unit;
  return {
    ...flipped,
    ...(secondaryFacing === undefined || flipped !== unit
      ? {}
      : { secondaryFacing }),
    ...(frontTurretFacing === undefined
      ? {}
      : { frontTurretOffset: (frontTurretFacing - unit.facing + 6) % 6 }),
    ...(mountFacings ? { mountFacings } : {}),
  };
}

/** Where only one group of weapons fires, the group that does the most harm. */
function ofBestGroup(
  { oneGroupFires }: IAIUnitState,
  weapons: readonly IWeapon[],
): readonly IWeapon[] {
  if (!oneGroupFires) return weapons;
  const worth = new Map<string, number>();
  for (const { damage, id } of weapons) {
    const group = oneGroupFires.get(id);
    if (group) worth.set(group, (worth.get(group) ?? 0) + damage);
  }
  // In a fixed order, so a tie goes the same way every time.
  const best = [...worth.keys()]
    .sort()
    .reduce<string | undefined>(
      (most, group) =>
        most === undefined || (worth.get(group) ?? 0) > (worth.get(most) ?? 0)
          ? group
          : most,
      undefined,
    );
  return weapons.filter(({ id }) => {
    const group = oneGroupFires.get(id);
    return group === undefined || group === best;
  });
}

/**
 * The punch, kick or hand weapon that costs those inside the most, with the
 * limbs that do not fire. MegaMek's computer strikes a building next door for
 * the enemy in it (PhysicalCalculator.java:319-322, 48fcb2f64) and takes the
 * attack that does the most. Here an enemy next door in the open comes first.
 */
function strikeAt(
  { enemies, weapons }: IShelterFireChoice,
  log: IHexFireLog,
  attackerId: string,
  board: IHexGrid,
  hex: IHexCoordinate,
  inside: readonly IUnitGameState[],
  chosenWeaponIds: readonly string[],
  /** What a point off the building is worth. */
  wearWorth: number,
): { readonly weaponIds: readonly string[]; readonly worth: number } {
  const { units } = log.currentState;
  const from = units[attackerId]?.position;
  const nextDoor = (at: IHexCoordinate | undefined) =>
    !!from && !!at && hexDistance(at, from) <= 1;
  const inTheOpen = enemies.some(({ unitId }) => {
    const at = units[unitId]?.position;
    return (
      at !== undefined &&
      nextDoor(at) &&
      !standingBuildingOf(board.hexes.get(coordToKey(at))?.terrain)
    );
  });
  // Asked as the order will be, so what is chosen here is not refused there.
  const strikes =
    inTheOpen || !nextDoor(hex)
      ? []
      : previewHexAttack({
          session: log,
          grid: board,
          attackerId,
          hex,
          targetKind: 'building',
          unitWeapons: weapons,
          chosenWeaponIds,
        }).strikes;
  let best = { weaponIds: [] as readonly string[], worth: 0 };
  for (const strike of strikes) {
    if (strike.reasons.length > 0) continue;
    const worth = averageBlows(strikes, strike).reduce(
      (sum, { damage, id, name }) =>
        damage * wearWorth +
        inside.reduce(
          (harm, target) =>
            harm +
            averageHarmInside(
              log,
              {
                hex,
                attackerId,
                damage,
                weaponId: id,
                weaponName: name,
                board,
              },
              target,
            ),
          sum,
        ),
      0,
    );
    if (worth > best.worth) best = { weaponIds: [strike.id], worth };
  }
  return best;
}

/** What `aimed` would do to the building, and what it costs those inside. */
function fireAt(
  choice: IShelterFireChoice,
  board: IHexGrid,
  hex: IHexCoordinate,
  inside: readonly IUnitGameState[],
  aimed: IAIUnitState,
): { readonly weaponIds: readonly string[]; readonly worth: number } {
  const { botPlayer, session, unit, weapons } = choice;
  const shooter = withTurnsOf(unit, aimed);
  const { currentState } = session;
  const log: IHexFireLog = {
    ...session,
    currentState: {
      ...currentState,
      units: { ...currentState.units, [unit.id]: shooter },
    },
  };
  const preview = previewHexAttack({
    session: log,
    grid: board,
    attackerId: unit.id,
    hex,
    targetKind: 'building',
    unitWeapons: weapons,
  });
  const allShotsHit = hexTargetAllShotsHit(
    'building',
    preview.range,
    board.hexes.get(coordToKey(hex)),
  );
  const building = standingBuildingOf(
    board.hexes.get(coordToKey(hex))?.terrain,
  );
  // Nothing says how soon it falls, so each point off it earns its part of
  // what the collapse would cost those inside now.
  const collapse = building
    ? inside.reduce(
        (sum, target) =>
          sum +
          averageCollapseHarm(target, {
            constructionFactor: building.constructionFactor,
            floors: building.level,
          }),
        0,
      )
    : 0;
  const wearWorth = building ? collapse / building.constructionFactor : 0;
  /** What each weapon takes off the building on average. */
  const wear = new Map<string, number>();
  const worthwhile = preview.weapons.flatMap(
    ({ weaponId, weaponName, shot }) => {
      const weapon = weapons.find(({ id }) => id === weaponId);
      if (!shot || !weapon) return [];
      const inferno = drawsInfernos(
        shooter,
        drawHexShotAmmo(unit.id, shooter, weaponId, weaponName, shot),
      );
      const blow = {
        hex,
        attackerId: unit.id,
        damage: damageToBuilding(
          shooter,
          { ...weapon, damage: shot.damage },
          preview.range,
          allShotsHit,
        ),
        weaponId,
        weaponName,
        board,
      };
      const harm = inside.reduce(
        (sum, target) =>
          sum +
          (inferno ? averageBurnInside : averageHarmInside)(log, blow, target),
        0,
      );
      const odds = getProbability(
        shot.toHitNumber ?? 0,
        hasGunneryAptitude(unit.abilities),
      );
      wear.set(weaponId, blow.damage * odds);
      const worth = (harm + blow.damage * wearWorth) * odds;
      return worth > 0 ? [{ ...weapon, damage: worth, heat: shot.heat }] : [];
    },
  );
  const fired =
    botPlayer.withinHeat?.(aimed, ofBestGroup(aimed, worthwhile)) ?? [];
  const guns = fired.map(({ id }) => id);
  // A building its own guns bring down is gone before the melee phase.
  const worn = guns.reduce((sum, id) => sum + (wear.get(id) ?? 0), 0);
  const excess = worn - (building?.constructionFactor ?? Infinity);
  const falls = excess >= 0;
  const strike = falls
    ? { weaponIds: [], worth: 0 }
    : strikeAt(choice, log, unit.id, board, hex, inside, guns, wearWorth);
  return {
    weaponIds: [...guns, ...strike.weaponIds],
    // It falls once: what is shot at it beyond that earns nothing.
    worth:
      fired.reduce((sum, { damage }) => sum + damage, strike.worth) -
      Math.max(0, excess) * wearWorth,
  };
}

/** A shot at a building and the arm flip or mount turns to order before it. */
export interface IShelterFire {
  readonly order: Omit<
    IHexAttackOrder,
    'frontTurretFacing' | 'secondaryFacing'
  > &
    Pick<ITurnPlan, 'frontTurretFacing' | 'secondaryFacing'>;
  readonly turns: Pick<ITurnPlan, 'flipArms' | 'turnMounts'>;
}

/**
 * The order to shell the building, or undefined when the volley does more. Turn
 * as for any target (MegaMek 48fcb2f64 FireControl.java:3085-3155). No melee is
 * expected after a building that would fall; the guns still count.
 */
export function chooseShelterFire(
  choice: IShelterFireChoice,
): IShelterFire | undefined {
  const { attack, botPlayer, enemies, session, shooter, unit } = choice;
  const board = effectiveSessionGrid(session, choice.grid);
  if (!board) return undefined;
  const infantryByHex = infantryInBuildings(
    session.currentState,
    enemies,
    board,
  );
  if (infantryByHex.size === 0) return undefined;

  let most = attack
    ? (botPlayer.volleyWorth?.(shooter, enemies, attack, board) ?? 0)
    : 0;
  let best: IShelterFire | undefined;
  for (const [key, inside] of infantryByHex) {
    const hex = inside[0]?.position;
    // Its own infantry in there would suffer as much.
    if (
      !hex ||
      Object.values(session.currentState.units).some(
        ({ destroyed, position, side }) =>
          !destroyed && side === unit.side && coordToKey(position) === key,
      )
    )
      continue;
    const aimed = holdsTorso(shooter)
      ? shooter
      : turnToBestVolley(
          shooter,
          (turned) => fireAt(choice, board, hex, inside, turned).worth,
        );
    const { weaponIds, worth } = fireAt(choice, board, hex, inside, aimed);
    if (worth <= most) continue;
    most = worth;
    const { secondaryFacing, frontTurretFacing, ...turns } = turnPlanOf(
      shooter,
      aimed,
    );
    best = {
      order: {
        attackerId: unit.id,
        hex,
        targetKind: 'building',
        weaponIds,
        ...(secondaryFacing === undefined ? {} : { secondaryFacing }),
        ...(frontTurretFacing === undefined ? {} : { frontTurretFacing }),
      },
      turns,
    };
  }
  return best;
}

/** Turn the unit as the choice asks and declare its shot; that ends its fire. */
export function declareShelterFire(
  session: IGameSession,
  { order, turns }: IShelterFire,
  weapons: readonly IWeapon[],
  grid: IHexGrid,
): IGameSession {
  return declareHexAttack(
    withPlannedShotOrders(session, order.attackerId, turns),
    order,
    weapons,
    grid,
  );
}
