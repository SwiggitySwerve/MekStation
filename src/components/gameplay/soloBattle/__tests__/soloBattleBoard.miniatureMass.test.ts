/**
 * The solo board passes each session unit's tonnage to the token adapter,
 * so its miniatures keep their weight class.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import { WeightClass } from '@/types/enums/WeightClass';
import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay';

import { buildSoloTokens } from '../soloBattleBoard.model';

function unitState(id: string, side: GameSide): IUnitGameState {
  return {
    id,
    side,
    unitType: 'BattleMech',
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
  };
}

describe('buildSoloTokens miniature weight', () => {
  it('sizes mechs from the session unit tonnage', () => {
    const session = {
      units: [
        {
          id: 'stinger',
          name: 'Stinger STG-3R',
          side: GameSide.Opponent,
          tonnage: 20,
        },
        { id: 'unknown', name: 'Atlas AS7-D', side: GameSide.Opponent },
      ],
      currentState: {
        units: {
          stinger: unitState('stinger', GameSide.Opponent),
          unknown: unitState('unknown', GameSide.Opponent),
        },
      },
    } as unknown as IGameSession;

    const tokens = buildSoloTokens(session, {
      playerIds: new Set<string>(),
      inspectedUnitId: null,
      activeUnitId: null,
      targetUnitId: null,
      validTargetIds: new Set<string>(),
    });

    const weight = (id: string) =>
      (
        tokens.find((token) => token.unitId === id) as unknown as Record<
          string,
          unknown
        >
      )?.weightClass;
    expect(weight('stinger')).toBe(WeightClass.LIGHT);
    expect(weight('unknown')).toBeUndefined();
  });
});
