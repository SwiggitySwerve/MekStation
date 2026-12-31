import {
  GameSide,
  type IGameCreatedPayload,
  type IGameUnit,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';

import { noStartReason } from '../noStartReason';

const unit = (
  name: string,
  side: GameSide,
  motionType?: GroundMotionType,
): IGameUnit => ({
  id: `${side}-${name}`,
  name,
  side,
  unitRef: 'x',
  pilotRef: 'x',
  gunnery: 4,
  piloting: 5,
  ...(motionType
    ? {
        unitType: UnitType.VEHICLE,
        motionType,
        vehicleInit: {
          motionType,
          originalCruiseMP: 4,
          armor: {},
          structure: {},
        },
      }
    : { unitType: UnitType.BATTLEMECH }),
});
/** The opening on a map without water. */
const dry = (...units: IGameUnit[]) =>
  createGameSession(
    {
      mapRadius: 8,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    units,
  ).events[0]!.payload as IGameCreatedPayload;

it('says nothing when every unit can start', () => {
  expect(noStartReason(dry(unit('Atlas', GameSide.Player)))).toBeUndefined();
});

it('says which unit needs water on which side', () => {
  expect(
    noStartReason(
      dry(unit('Neptune', GameSide.Player, GroundMotionType.SUBMARINE)),
    ),
  ).toBe(
    'Neptune needs water, and your side of this map has none free. Choose another map or unit.',
  );
});

it('names several boats once each, side by side', () => {
  const boat = (name: string, side: GameSide) =>
    unit(name, side, GroundMotionType.NAVAL);
  const reason = noStartReason(
    dry(
      boat('Sea Skimmer', GameSide.Player),
      unit('Silverfin', GameSide.Player, GroundMotionType.HYDROFOIL),
      boat('Monitor', GameSide.Opponent),
      { ...boat('Monitor', GameSide.Opponent), id: 'second' },
    ),
  );

  expect(reason).toBe(
    'Sea Skimmer and Silverfin need water, and your side of this map has none free. ' +
      "Monitor needs water, and the enemy's side of this map has none free. " +
      'Choose another map or unit.',
  );
});
