/**
 * The pilot abilities that change what a hex costs to enter. MegaMek
 * 48fcb2f64a1b, Terrain.java:404-578 (`movementCost`) and, for Mountaineer's
 * levels, MoveStep.java:3562-3576.
 */
import type {
  IGameUnit,
  IHex,
  IHexCoordinate,
  IMovementDeclaredPayload,
} from '@/types/gameplay';

import { resolveBotMovementCostContext } from '@/simulation/ai/BotPlayerMovementDecision';
import { getValidMoveCandidates } from '@/simulation/ai/MoveAI.movement';
import { SeededRandom } from '@/simulation/core';
import { planRunnerMovementLeg } from '@/simulation/runner/phases/movementCommit';
import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { getMovementStepCostBreakdown } from '@/utils/gameplay/movement/calculations';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachable';

import { planAuthoritativeAIMovement } from '../aiMovementPlanning';
import { createMinimalGrid, toAIUnitState } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';

const ARCHER = 'battlemechs/1-age-of-war/standard/Archer ARC-2R';
const QUAD = 'battlemechs/1-age-of-war/standard/Scorpion SCP-1N';
const TANK = 'vehicles/Vedette Medium Tank';

/** The attacker starts here facing north; `ahead(n)` is n hexes in front. */
const START = { q: -2, r: 5 };
const ahead = (hexes: number): IHexCoordinate => ({
  q: START.q,
  r: START.r - hexes,
});

/** A battle in a movement phase with `terrain` in the hexes before the attacker. */
function marching(
  unit: string | CatalogUnitFile,
  pilot: Partial<IGameUnit>,
  terrain: string,
  hexes: number,
  elevation = 0,
): ICatalogBattle {
  const battle = catalogBattle(unit, 10, undefined, [], {
    attackerPilot: pilot,
  });
  const hexesByKey = battle.session.getGrid().hexes as Map<string, IHex>;
  // Five columns wide, so that no way round is cheaper than straight ahead.
  for (let step = 1; step <= hexes; step++) {
    for (let side = -2; side <= 2; side++) {
      const key = `${START.q + side},${ahead(step).r}`;
      const hex = hexesByKey.get(key);
      if (!hex) throw new Error(`No hex ${key}`);
      hexesByKey.set(key, { ...hex, terrain, elevation });
    }
  }
  toMovement(battle.session);
  return battle;
}

function toMovement(session: InteractiveSession): void {
  for (let phases = 0; phases < 10; phases++) {
    if (session.getSession().currentState.phase === GamePhase.Movement) return;
    session.advancePhase();
  }
  throw new Error('The battle never reached the movement phase');
}

/** The player's move order; what it recorded, or null when refused. */
function order(
  session: InteractiveSession,
  to: IHexCoordinate,
): IMovementDeclaredPayload | null {
  const from = session.getSession().events.length;
  session.applyMovement('attacker', to, Facing.North, MovementType.Walk);
  const declared = session
    .getSession()
    .events.slice(from)
    .find(({ type }) => type === GameEventType.MovementDeclared);
  return declared ? (declared.payload as IMovementDeclaredPayload) : null;
}

/** Whether each move path lets the attacker walk `to`. */
function walks(battle: ICatalogBattle, to: IHexCoordinate) {
  const { session, attacker } = battle;
  const unit = session.getSession().currentState.units.attacker;
  const capability = session.getMovementCapability('attacker');
  if (!capability) throw new Error('The attacker cannot move');
  const grid = session.getGrid();
  const same = (hex: IHexCoordinate) => hex.q === to.q && hex.r === to.r;

  const preview = deriveReachableHexes(
    unit,
    MovementType.Walk,
    grid,
    capability,
  ).some((entry) => entry.reachable && same(entry.hex));
  const aiUnit = toAIUnitState(unit, attacker.weapons, 4);
  const computer = getValidMoveCandidates(
    grid,
    {
      unitId: 'attacker',
      coord: unit.position,
      facing: unit.facing,
      prone: false,
    },
    MovementType.Walk,
    capability,
    resolveBotMovementCostContext(MovementType.Walk, capability, aiUnit),
  ).some((move) => same(move.destination));
  const payload = {
    unitId: 'attacker',
    from: unit.position,
    to,
    facing: Facing.North,
    movementType: MovementType.Walk,
    mpUsed: 0,
    heatGenerated: 0,
  };
  const simulator = planRunnerMovementLeg({
    grid,
    unitId: 'attacker',
    unit,
    payload,
    validationCapability: capability,
    validationHeat: unit.heat,
  }).validation.valid;
  // The check of the computer's chosen move in a player's battle.
  const computerCommit = planAuthoritativeAIMovement({
    session: session.getSession(),
    grid,
    unitId: 'attacker',
    unit,
    capability,
    moveEvent: { type: GameEventType.MovementDeclared, payload },
  }).valid;
  const player = order(session, to) !== null;
  return { preview, computer, computerCommit, simulator, player };
}

const EVERY_PATH = {
  preview: true,
  computer: true,
  computerCommit: true,
  simulator: true,
  player: true,
};
const NO_PATH = {
  preview: false,
  computer: false,
  computerCommit: false,
  simulator: false,
  player: false,
};

const animalistic = (): CatalogUnitFile => ({
  ...readCatalogUnit(ARCHER),
  quirks: ['animalistic'],
});

describe.each([
  // Heavy woods cost a walking Mek 3 MP a hex.
  ['Forest Ranger', 'tm_forest_ranger', ARCHER, TerrainType.HeavyWoods, 2],
  // Mud costs 2 MP a hex, and nothing extra for Swamp Beast.
  ['Swamp Beast in mud', 'tm_swamp_beast', ARCHER, TerrainType.Mud, 3],
  // A swamp costs a Mek 2 MP a hex, a tracked vehicle 3.
  ['Swamp Beast in a swamp', 'tm_swamp_beast', ARCHER, TerrainType.Swamp, 3],
  ['Swamp Beast on tracks', 'tm_swamp_beast', TANK, TerrainType.Swamp, 2],
  [
    'Animal Mimicry on four legs',
    'animal_mimic',
    QUAD,
    TerrainType.HeavyWoods,
    3,
  ],
  ['Mountaineer on tracks', 'tm_mountaineer', TANK, TerrainType.Rough, 3],
] as const)('%s', (_name, ability, unit, terrain, hexes) => {
  const move = (abilities: readonly string[]) =>
    walks(
      marching(unit, { abilities: [...abilities] }, terrain, hexes),
      ahead(hexes),
    );

  it('makes a walk possible that is too long without it', () => {
    expect(move([])).toEqual(NO_PATH);
    expect(move([ability])).toEqual(EVERY_PATH);
  });
});

describe('Animal Mimicry on two legs', () => {
  const move = (unit: string | CatalogUnitFile) =>
    walks(
      marching(
        unit,
        { abilities: ['animal_mimic'] },
        TerrainType.HeavyWoods,
        2,
      ),
      ahead(2),
    );

  it('works only for a Mek with the animalistic quirk', () => {
    expect(move(ARCHER)).toEqual(NO_PATH);
    expect(move(animalistic())).toEqual(EVERY_PATH);
  });
});

describe('Mountaineer levels', () => {
  it('saves a tracked vehicle 1 MP on a level as well', () => {
    const climb = (abilities: string[]) =>
      walks(marching(TANK, { abilities }, TerrainType.Rough, 3, 1), ahead(3));
    expect(climb([])).toEqual(NO_PATH);
    expect(climb(['tm_mountaineer'])).toEqual(EVERY_PATH);
  });
});

describe('Terrain relief', () => {
  it('stacks, and never makes woods cheaper than open ground', () => {
    const grid = createMinimalGrid(3);
    const hex = grid.hexes.get('0,0')!;
    (grid.hexes as Map<string, typeof hex>).set('0,0', {
      ...hex,
      terrain: TerrainType.LightWoods,
    });
    const step = getMovementStepCostBreakdown(
      grid,
      { q: 0, r: 0 },
      'walk',
      { q: 0, r: 1 },
      {
        pilotAbilities: ['tm_forest_ranger', 'animal_mimic'],
        animalMimicGait: true,
      },
    );
    expect(step.mpCost).toBe(1);
  });
});

describe('A battle rebuilt from its events', () => {
  it('keeps the ability and the legs the pilot moves with', () => {
    const battle = catalogBattle(QUAD, 10, undefined, [], {
      attackerPilot: { abilities: ['animal_mimic'] },
      woods: [ahead(1), ahead(2), ahead(3)],
    });
    const rebuilt = InteractiveSession.fromHydratedSession(
      battle.session.getSession(),
      {
        random: new SeededRandom(7),
        d6Roller: () => 3,
        playerUnits: [battle.attacker],
        opponentUnits: [battle.target],
      },
    );
    toMovement(rebuilt);

    expect(order(rebuilt, ahead(3))?.mpUsed).toBe(6);
  });
});
