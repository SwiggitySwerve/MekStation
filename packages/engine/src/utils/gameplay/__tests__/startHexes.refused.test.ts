/** The units of an opening whose start their own movement rules refuse. */
import { createHash } from 'node:crypto';

import { TerrainPreset } from '@/types/encounter';
import {
  GameSide,
  type IGameCreatedPayload,
  type IGameUnit,
  type IHexTerrain,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { trialSite } from '../battlefield/__tests__/trialSites';
import { generateBattlefield } from '../battlefield/generate';
import { readBattleDeployment } from '../deployPlacement';
import { createGameSession } from '../gameSessionCore';
import { coordToKey, hexesInRange } from '../hexMath';
import { SUPPORTED_MAP_RADII } from '../mapRadii';
import { createEncounterGrid, seedHexTerrainFromGrid } from '../sessionTerrain';
import { unitsWithoutStart } from '../startHexes';

const vehicle = (motionType: GroundMotionType) => ({
  unitType: UnitType.VEHICLE,
  motionType,
  vehicleInit: { motionType, originalCruiseMP: 4, armor: {}, structure: {} },
});
const unit = (
  id: string,
  side: GameSide,
  kind: Partial<IGameUnit>,
): IGameUnit => ({
  id,
  name: id,
  side,
  unitRef: 'x',
  pilotRef: 'x',
  gunnery: 4,
  piloting: 5,
  ...kind,
});
const boats = (side: GameSide, count: number) =>
  Array.from({ length: count }, (_, index) =>
    unit(`${side}-boat${index}`, side, vehicle(GroundMotionType.NAVAL)),
  );

const opening = (
  radius: number,
  units: readonly IGameUnit[],
  hexTerrain?: readonly IHexTerrain[],
  preferOpenStarts = true,
) =>
  createGameSession(
    {
      mapRadius: radius,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    units,
    { hexTerrain, preferOpenStarts },
  ).events[0]!.payload as IGameCreatedPayload;

function riverValley(
  seed: number,
  radius: (typeof SUPPORTED_MAP_RADII)[number],
) {
  const made = generateBattlefield({
    site: trialSite('valley', 'river', { woods: 'usual', hills: 'usual' }),
    seed,
    radius,
  });
  if (!made.ok) throw new Error(`no map ${seed}`);
  return made.battlefield.hexes;
}
const names = (payload: IGameCreatedPayload) =>
  unitsWithoutStart(payload).map(({ name }) => name);

it('names the boats of four that stay on dry ground of a river valley', () => {
  const forces = boats(GameSide.Player, 4);
  const payload = opening(5, forces, riverValley(2, 5));

  // The other two find water; these two stay on their dry hexes.
  expect(names(payload)).toEqual(['player-boat2', 'player-boat3']);
  expect(
    readBattleDeployment(payload)
      .placements.slice(2)
      .map(({ position }) => coordToKey(position)),
  ).toEqual(['-4,5', '-1,5']);
});

it('names a boat on a map without any terrain', () => {
  expect(names(opening(8, boats(GameSide.Opponent, 1)))).toEqual([
    'opponent-boat0',
  ]);
});

it('asks nothing about a boat that arrives later or is carried', () => {
  const payload = opening(8, [
    unit('mek', GameSide.Player, { unitType: UnitType.BATTLEMECH }),
    ...boats(GameSide.Player, 1),
  ]);
  const namesWith = (change: Partial<IGameUnit>) =>
    names({
      ...payload,
      units: payload.units.map((one) =>
        one.id === 'mek' ? one : { ...one, ...change },
      ),
    });

  expect(namesWith({})).toEqual(['player-boat0']);
  expect(namesWith({ arrivesOnTurn: 3 })).toEqual([]);
  expect(
    namesWith({ aboard: { carrierId: 'mek', room: 0, space: 1 } }),
  ).toEqual([]);
});

it('does not name a ship where a lake has room for it', () => {
  // A pond of seven hexes on the player's side, away from the usual start.
  const lake = hexesInRange({ q: 1, r: 3 }, 1).map((coordinate) => ({
    coordinate,
    elevation: 0,
    features: [{ type: TerrainType.Water, level: 1 }],
  }));
  const payload = opening(8, boats(GameSide.Player, 1), lake);

  expect(lake.map(({ coordinate }) => coordToKey(coordinate))).toContain(
    coordToKey(payload.units[0]!.startHex!),
  );
  expect(names(payload)).toEqual([]);
});

it('names none of hovercraft, wheels and a BattleMech on the river map', () => {
  const forces = [
    unit('hover', GameSide.Player, vehicle(GroundMotionType.HOVER)),
    unit('wheeled', GameSide.Player, vehicle(GroundMotionType.WHEELED)),
    unit('mek', GameSide.Player, { unitType: UnitType.BATTLEMECH }),
  ];

  expect(names(opening(5, forces, riverValley(2, 5)))).toEqual([]);
});

it('leaves the openings of 200 preset battles as they were', () => {
  const kinds: readonly Partial<IGameUnit>[] = [
    { unitType: UnitType.BATTLEMECH },
    vehicle(GroundMotionType.HOVER),
    vehicle(GroundMotionType.WHEELED),
    vehicle(GroundMotionType.NAVAL),
  ];
  const forces = [GameSide.Player, GameSide.Opponent].flatMap((side) =>
    kinds.map((kind, index) => unit(`${side}${index}`, side, kind)),
  );
  const presets = Object.values(TerrainPreset);
  const digest = createHash('sha256');
  for (let battle = 0; battle < 200; battle++) {
    const radius = SUPPORTED_MAP_RADII[battle % SUPPORTED_MAP_RADII.length]!;
    const grid = createEncounterGrid({
      radius,
      terrain: presets[battle % presets.length]!,
      mapNumber: battle,
    });
    const payload = opening(
      radius,
      forces,
      seedHexTerrainFromGrid(grid),
      battle % 2 === 0,
    );
    // Asking changes nothing.
    unitsWithoutStart(payload);
    digest.update(
      payload.units
        .map(({ id, startHex }) =>
          startHex ? `${id}@${coordToKey(startHex)}` : id,
        )
        .join(),
    );
  }
  expect(digest.digest('hex')).toBe(
    '182321b5f3e48e9305ebd3c9c3f54aae96e05f9fb7b2022ff8cf87f9a1216d53',
  );
});
