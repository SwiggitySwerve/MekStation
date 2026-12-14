/** @spec openspec/specs/game-session-management/spec.md */
import type {
  IGameCreatedPayload,
  IGameUnit,
  IHexCoordinate,
} from '@/types/gameplay';

import { Facing, GameSide } from '@/types/gameplay';
import { battleRadiusSchema } from '@/types/gameplay/BattleLimits';

import { battleRuleEnabled, readBattleOpening } from './battleOpening';
import { coordToKey, hexDistance, hexesInRange } from './hexMath';

export const PLAYER_DEPLOY_ROW = 5;
export const OPPONENT_DEPLOY_ROW = -5;

/** A unit's deploy hex and facing at GameCreated. */
export interface IDeployPlacement {
  readonly position: IHexCoordinate;
  readonly facing: Facing;
}

/** Every projection selects deployment semantics from the same verified producer. */
export function readBattleDeployment(input: IGameCreatedPayload): {
  readonly payload: IGameCreatedPayload;
  readonly placements: readonly IDeployPlacement[];
  readonly campaignDeployment: boolean;
} {
  const payload = readBattleOpening(input);
  const campaignDeployment = battleRuleEnabled(payload, 'campaignDeployment');
  const placements = deployPlacementsFor(
    payload.units,
    campaignDeployment ? payload.config.mapRadius : undefined,
  );
  return { payload, placements, campaignDeployment };
}

/**
 * Returns one deploy placement per unit, in the order given: Player units
 * on row PLAYER_DEPLOY_ROW (+5) facing North, every other side on row
 * OPPONENT_DEPLOY_ROW (-5) facing South, and q = the unit's index among
 * the units of its own side so far, minus 2. Development battles keep
 * every legal placement and fit overflow on the same half of the board.
 * The engine's GameCreated
 * reducer, the replay hex-map projection and the fog view model (for a
 * contact never observed) all place units with it.
 */
export function deployPlacementsFor(
  units: readonly Pick<IGameUnit, 'side'>[],
  fitRadius?: number,
): readonly IDeployPlacement[] {
  let playerIndex = 0;
  let opponentIndex = 0;
  const preferred = units.map((unit) => {
    const isPlayer = unit.side === GameSide.Player;
    const col = isPlayer ? playerIndex++ : opponentIndex++;
    return {
      position: {
        q: col - 2,
        r: isPlayer ? PLAYER_DEPLOY_ROW : OPPONENT_DEPLOY_ROW,
      },
      facing: isPlayer ? Facing.North : Facing.South,
    };
  });
  if (fitRadius === undefined) return preferred;
  const radius = battleRadiusSchema.parse(fitRadius);
  const center = { q: 0, r: 0 };
  const onBoard = ({ position }: IDeployPlacement) =>
    hexDistance(position, center) <= radius;
  if (preferred.every(onBoard)) return preferred;
  const occupied = new Set(
    preferred.filter(onBoard).map(({ position }) => coordToKey(position)),
  );
  const candidates = hexesInRange(center, radius);
  return preferred.map((placement) => {
    if (onBoard(placement)) return placement;
    // hexesInRange has a stable axial order, including ties for nearest.
    let best: IHexCoordinate | undefined;
    let distance = Infinity;
    for (const candidate of candidates) {
      if (
        candidate.r * placement.position.r <= 0 ||
        occupied.has(coordToKey(candidate))
      )
        continue;
      const next = hexDistance(candidate, placement.position);
      if (next < distance) {
        best = candidate;
        distance = next;
      }
    }
    if (!best) throw new Error('Force does not fit its deployment zone');
    occupied.add(coordToKey(best));
    return { ...placement, position: best };
  });
}
