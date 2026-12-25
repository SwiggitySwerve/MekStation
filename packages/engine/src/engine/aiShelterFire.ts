/**
 * When the computer shoots at a building instead of a unit: infantry inside
 * loses more to the share of the attack that reaches it than the volley the
 * computer would fire otherwise does (`buildingOccupants.RULES.md`).
 */
import type { IAttackEvent } from '@/simulation/ai/AIPlayerEvents';
import type { BotPlayer } from '@/simulation/ai/BotPlayer';
import type { IAIUnitState, IWeapon } from '@/simulation/ai/types';
import type {
  IGameSession,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IHexGrid } from '@/types/gameplay/HexGridInterfaces';

import { averageHarmInside } from '@/utils/gameplay/buildingCollapse';
import { standingBuildingOf } from '@/utils/gameplay/buildingShelter';
import { clusterRackSize } from '@/utils/gameplay/clusterWeapons';
import { expectedClusterHitsForSize } from '@/utils/gameplay/damage/expectedDamage';
import { damageAtRange } from '@/utils/gameplay/damage/rangeDamage';
import {
  drawHexShotAmmo,
  drawsInfernos,
  type IHexAttackOrder,
  previewHexAttack,
} from '@/utils/gameplay/hexAttack';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { hexTargetAllShotsHit } from '@/utils/gameplay/hexTarget';
import { hasGunneryAptitude } from '@/utils/gameplay/naturalAptitude';
import { effectiveSessionGrid } from '@/utils/gameplay/sessionTerrain';
import { averageSmallUnitDamage } from '@/utils/gameplay/smallUnitFire';
import { getProbability } from '@/utils/gameplay/toHit/aggregation';

interface IShelterFireChoice {
  readonly session: IGameSession;
  readonly grid: IHexGrid | undefined;
  readonly unit: IUnitGameState;
  readonly weapons: readonly IWeapon[];
  /** The firing unit and the other side's, as the computer knows them. */
  readonly shooter: IAIUnitState;
  readonly enemies: readonly IAIUnitState[];
  readonly botPlayer: BotPlayer;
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
  const rack = allShotsHit ? undefined : clusterRackSize(id, name, distance);
  return rack === undefined
    ? damage
    : (damage * expectedClusterHitsForSize(rack, 0)) / rack;
}

/** The order to shell the building, or undefined when the volley does more. */
export function chooseShelterFire(
  choice: IShelterFireChoice,
): IHexAttackOrder | undefined {
  const { attack, botPlayer, enemies, session, shooter, unit, weapons } =
    choice;
  const board = effectiveSessionGrid(session, choice.grid);
  if (!board) return undefined;
  const { units } = session.currentState;
  const infantryByHex = new Map<string, IUnitGameState[]>();
  for (const { unitId } of enemies) {
    const enemy = units[unitId];
    const kind = enemy?.combatState?.kind;
    if (!enemy || (kind !== 'platoon' && kind !== 'squad')) continue;
    const key = coordToKey(enemy.position);
    if (!standingBuildingOf(board.hexes.get(key)?.terrain)) continue;
    infantryByHex.set(key, [...(infantryByHex.get(key) ?? []), enemy]);
  }
  if (infantryByHex.size === 0) return undefined;

  let most = attack
    ? botPlayer.volleyWorth(shooter, enemies, attack, board)
    : 0;
  let best: IHexAttackOrder | undefined;
  for (const [key, inside] of infantryByHex) {
    const hex = inside[0]?.position;
    // Its own infantry in there would suffer as much.
    if (
      !hex ||
      Object.values(units).some(
        ({ destroyed, position, side }) =>
          !destroyed && side === unit.side && coordToKey(position) === key,
      )
    )
      continue;
    const preview = previewHexAttack({
      session,
      grid: board,
      attackerId: unit.id,
      hex,
      targetKind: 'building',
      unitWeapons: weapons,
    });
    const allShotsHit = hexTargetAllShotsHit(
      'building',
      preview.range,
      board.hexes.get(key),
    );
    const worthwhile = preview.weapons.flatMap(
      ({ weaponId, weaponName, shot }) => {
        const weapon = weapons.find(({ id }) => id === weaponId);
        if (!shot || !weapon) return [];
        // Infernos do not reach the infantry inside.
        if (
          drawsInfernos(
            unit,
            drawHexShotAmmo(unit.id, unit, weaponId, weaponName),
          )
        )
          return [];
        const blow = {
          hex,
          attackerId: unit.id,
          damage: damageToBuilding(unit, weapon, preview.range, allShotsHit),
          weaponId,
          weaponName,
          board,
        };
        const harm = inside.reduce(
          (sum, target) => sum + averageHarmInside(session, blow, target),
          0,
        );
        const odds = getProbability(
          shot.toHitNumber ?? 0,
          hasGunneryAptitude(unit.abilities),
        );
        return harm * odds > 0
          ? [{ ...weapon, damage: harm * odds, heat: shot.heat }]
          : [];
      },
    );
    const fired = botPlayer.withinHeat(shooter, worthwhile);
    const worth = fired.reduce((sum, { damage }) => sum + damage, 0);
    if (worth <= most) continue;
    most = worth;
    best = {
      attackerId: unit.id,
      hex,
      targetKind: 'building',
      weaponIds: fired.map(({ id }) => id),
    };
  }
  return best;
}
