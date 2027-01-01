/** The computer keeps off ice that may break under it (`AIIce.ts`). */
import type { IHexCoordinate, IUnitGameState } from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { planAuthoritativeAIMovement } from '@/engine/aiMovementPlanning';
import { toAIUnitState } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { Facing, MovementType, TerrainType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { planRunnerMovementLeg } from '../../runner/phases/movementCommit';
import { priceWays } from '../AIWays';
import { BotPlayer } from '../BotPlayer';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const TANK = 'vehicles/Vedette Medium Tank';
const PLATOON = 'infantry/foot-platoon-rifle';
const RADIUS = 8;
const NORTH: IHexCoordinate = { q: 0, r: -8 };
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

type IsIce = (at: IHexCoordinate) => boolean;
/** No way round: the ice reaches both sides of the map. */
const river: IsIce = ({ r }) => r >= 1 && r <= 2;
const pond: IsIce = (at) => hexDistance(at, { q: 0, r: 1 }) <= 1;
/** Ice across the map but for its western end, which is land. */
const bay: IsIce = ({ q, r }) => river({ q, r }) && q > -5;

function boardWith(isIce: IsIce, depth = 2) {
  const board = createHexGrid({ radius: RADIUS });
  const terrain = terrainStringFromFeatures([
    { type: TerrainType.Water, level: depth },
    { type: TerrainType.Ice, level: 1 },
  ]);
  board.hexes.forEach((hex, key) => {
    if (isIce(hex.coord)) board.hexes.set(key, { ...hex, terrain });
  });
  return board;
}

const battle = (source: string) =>
  catalogBattle(source, 6, ATLAS).session.getSession();

const stateOf = (source: string, r: number): IUnitGameState => ({
  ...battle(source).currentState.units.attacker!,
  position: { q: 0, r },
  facing: Facing.North,
});

/** The hexes one computer unit enters, turn by turn, for one seed. */
function drive(
  isIce: IsIce,
  {
    source = TANK,
    start = 5,
    turns = 6,
    seed = 1,
    depth = 2,
    jumpMP = 0,
    ai = {},
    seesEnemy = true,
  }: {
    readonly source?: string;
    readonly start?: number;
    readonly turns?: number;
    readonly seed?: number;
    readonly depth?: number;
    readonly jumpMP?: number;
    readonly ai?: Partial<ReturnType<typeof toAIUnitState>>;
    readonly seesEnemy?: boolean;
  } = {},
): readonly IHexCoordinate[] {
  const grid = boardWith(isIce, depth);
  const session = battle(source);
  const bot = new BotPlayer(new SeededRandom(seed));
  const capability = { walkMP: 4, runMP: 6, jumpMP };
  const entered: IHexCoordinate[] = [];
  let unit = stateOf(source, start);
  for (let turn = 0; turn < turns; turn++) {
    const moveEvent = bot.playMovementPhase(
      { ...toAIUnitState(unit, [], 4), ...ai },
      grid,
      capability,
      seesEnemy
        ? [
            {
              ...toAIUnitState(stateOf(ATLAS, 0), [], 4),
              unitId: 'enemy',
              position: NORTH,
            },
          ]
        : [],
    );
    if (!moveEvent) break;
    const { path, valid } = planAuthoritativeAIMovement({
      session,
      grid,
      unitId: unit.id,
      unit,
      capability,
      moveEvent,
    });
    expect(valid).toBe(true);
    const { to, facing, movementType } = moveEvent.payload;
    entered.push(
      ...(movementType === MovementType.Jump ? [to] : path!.slice(1)),
    );
    unit = { ...unit, position: to, facing };
  }
  return entered;
}

const iceIn = (hexes: readonly IHexCoordinate[], isIce: IsIce): number =>
  hexes.filter(isIce).length;

describe.each([
  ['a tank', TANK],
  ["a 'Mech", ATLAS],
])('%s', (_name, source) => {
  it('goes round a frozen pond to its enemy', () => {
    for (const seed of SEEDS) {
      const entered = drive(pond, { source, seed });
      expect(iceIn(entered, pond)).toBe(0);
      expect(hexDistance(entered.at(-1)!, NORTH)).toBeLessThan(8);
    }
  });

  it('crosses a frozen river by the shortest way when there is no other', () => {
    for (const seed of SEEDS) {
      const entered = drive(river, { source, seed });
      expect(iceIn(entered, river)).toBe(2);
      expect(hexDistance(entered.at(-1)!, NORTH)).toBeLessThan(8);
    }
  });

  it('leaves the ice it stands on for the nearest shore', () => {
    // From (0, 2) one hex of ice more leads out to the north.
    for (const seed of SEEDS)
      expect(
        iceIn(drive(river, { source, start: 2, turns: 1, seed }), river),
      ).toBeLessThanOrEqual(1);
  });
});

it.each([
  [
    'a mission edge',
    { missionGoal: { edge: 'north', size: hexagonOf(RADIUS) } },
  ],
  ['a retreat', { isRetreating: true, retreatTargetEdge: 'north' }],
  ['a point', { missionGoal: { hex: { q: 0, r: -7 } } }],
  ['an enemy out of range', {}],
] as const)(
  'goes along the shore to the land on the way to %s',
  (_name, ai) => {
    for (const seed of SEEDS) {
      const round = drive(bay, { ai, seed, turns: 8 });
      expect(iceIn(round, bay)).toBe(0);
      expect(round.at(-1)!.r).toBeLessThan(-5);
      const over = drive(river, { ai, seed, turns: 5 });
      expect(iceIn(over, river)).toBe(2);
      expect(over.at(-1)!.r).toBeLessThan(-5);
    }
  },
);

it('goes round the ice to where it looks for an enemy it cannot see', () => {
  const looks = { ai: { searchHex: NORTH }, seesEnemy: false, turns: 8 };
  for (const seed of SEEDS) {
    const round = drive(bay, { ...looks, seed });
    expect(iceIn(round, bay)).toBe(0);
    expect(round.at(-1)!.r).toBeLessThan(-5);
  }
});

describe.each([
  ['an edge', { missionGoal: { edge: 'north', size: hexagonOf(RADIUS) } }],
  ['a retreat', { isRetreating: true, retreatTargetEdge: 'north' }],
  ['a point', { missionGoal: { hex: { q: 0, r: -7 } } }],
] as const)('bound for %s', (_name, ai) => {
  it.each([
    [2, 0],
    [4, 0],
    [5, 0],
    [7, 1],
  ])('with land %i hexes aside, enters %i hexes of ice', (aside, onIce) => {
    const row: IsIce = ({ q, r }) => r === 1 && q > -aside;
    for (const start of [2, 4])
      for (const seed of SEEDS.slice(0, 4)) {
        const entered = drive(row, { ai, seed, start, turns: 8 });
        expect(iceIn(entered, row)).toBe(onIce);
        expect(entered.at(-1)!.r).toBeLessThanOrEqual(1 - RADIUS);
      }
  });
});

it('looks for a way round even where crossing brings it far ahead', () => {
  const over = {
    destination: { q: 0, r: -1 },
    facing: Facing.North,
    movementType: MovementType.Run,
    mpCost: 4,
    heatGenerated: 0,
  };
  const round = { ...over, mpCost: 9 };
  const [move] = priceWays(
    [over],
    toAIUnitState(stateOf(TANK, 3), [], 4),
    boardWith(pond),
    () => [round],
    ({ avoidsIce }) =>
      avoidsIce ? { cost: -9000, onIce: false } : { cost: -1500, onIce: true },
  );
  expect(move).toMatchObject({ mpCost: 9, avoidsIce: true, wayCost: -9000 });
});

it('does not land on ice from a jump when it can land beside it', () => {
  for (const seed of SEEDS)
    expect(
      iceIn(drive(pond, { source: ATLAS, seed, jumpMP: 5, turns: 4 }), pond),
    ).toBe(0);
});

it('moves about freely where everything is ice', () => {
  const everywhere = () => true;
  for (const seed of SEEDS)
    expect(
      hexDistance(drive(everywhere, { seed, turns: 3 }).at(-1)!, NORTH),
    ).toBeLessThan(8);
});

it.each([
  ['infantry', { source: PLATOON }],
  ['a tank on ice without water under it', { depth: 0 }],
] as const)('goes straight over the ice as %s', (_name, options) => {
  const crossed = SEEDS.map((seed) =>
    iceIn(drive(pond, { ...options, seed }), pond),
  );
  expect(Math.max(...crossed)).toBeGreaterThan(0);
});

it('takes the same way round in the battle and in the simulator', () => {
  const grid = boardWith(pond);
  const unit = stateOf(TANK, 3);
  const capability = { walkMP: 7, runMP: 11, jumpMP: 0 };
  const payload = {
    unitId: unit.id,
    from: unit.position,
    to: { q: 0, r: -1 },
    facing: Facing.North,
    movementType: MovementType.Run,
    avoidsIce: true as const,
    mpUsed: 0,
    heatGenerated: 0,
  };
  const plans = [
    planAuthoritativeAIMovement({
      session: battle(TANK),
      grid,
      unitId: unit.id,
      unit,
      capability,
      moveEvent: { type: 'movement_declared' as never, payload },
    }),
    planRunnerMovementLeg({
      grid,
      unitId: unit.id,
      unit,
      payload,
      validationCapability: capability,
      validationHeat: 0,
    }).validation,
  ];
  for (const { path, valid } of plans) {
    expect(valid).toBe(true);
    expect(iceIn(path!, pond)).toBe(0);
  }
});
