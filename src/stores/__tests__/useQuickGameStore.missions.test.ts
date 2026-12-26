/**
 * Quick Game scenario types: what each records at launch, the convoy trucks it
 * adds, and that the longer force survives reload and "play again". Launches go
 * through the real adapter and engine, on the committed catalog files.
 */
import '@/lib/p2p/localBattleHost';
import { waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { isBatteredForceOpening } from '@/constants/scenario/modifiers/batteredForce';
import { DAMAGED_UNITS } from '@/constants/scenario/modifiers/forceModifiers';
import { loadEnemyForces } from '@/constants/scenario/rats';
import * as recovery from '@/engine/InteractiveSession.persistence';
import { quickGameScenarioRequest } from '@/lib/quick-game/quickGameOpponent';
import { scenarioGenerator } from '@/services/generators';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameEventType, GameSide, type IGameSession } from '@/types/gameplay';
import {
  createQuickGameInstance,
  createQuickGameUnit,
  QuickGameStep,
  type IQuickGameInstance,
  type IQuickGameScenarioConfig,
} from '@/types/quickgame';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { useQuickGameStore } from '../useQuickGameStore';

jest.mock('@/engine/InteractiveSession.persistence', () => {
  const actual = jest.requireActual<
    typeof import('@/engine/InteractiveSession.persistence')
  >('@/engine/InteractiveSession.persistence');
  return {
    __esModule: true,
    ...actual,
    persistInteractiveLaunchRecoveryLog: jest.fn(async () => undefined),
  };
});

const TRUCKS = [1, 2, 3, 4].map((n) => `convoy-truck-${n}`);

const atlas = () =>
  createQuickGameUnit({
    sourceUnitId: 'atlas-as7-d',
    name: 'Atlas AS7-D',
    chassis: 'Atlas',
    variant: 'AS7-D',
    bv: 1897,
    tonnage: 100,
    maxArmor: {},
    maxStructure: {},
  });

beforeAll(loadEnemyForces);

function setUp(
  scenarioType: IQuickGameScenarioConfig['scenarioType'],
  hiddenInformation?: IQuickGameScenarioConfig['hiddenInformation'],
): IQuickGameInstance {
  const game = createQuickGameInstance();
  game.step = QuickGameStep.Review;
  game.scenarioConfig = {
    ...game.scenarioConfig,
    scenarioType,
    modifierCount: 0,
    enemyFaction: 'PIR',
    ...(hiddenInformation && { hiddenInformation }),
  };
  const force = (name: string) => ({
    name,
    units: [atlas(), atlas()],
    totalBV: 3794,
    totalTonnage: 200,
  });
  game.playerForce = force('Player');
  game.scenario = scenarioGenerator.generate(
    quickGameScenarioRequest(game, 54321),
  );
  game.opponentForce = force('Opponent');
  useQuickGameStore.setState({ game, error: null, isLoading: false });
  useQuickGameStore.getState().setSeedOverride(54321);
  return game;
}

/** The session the launch handed to the battle screen. */
async function launch(): Promise<IGameSession> {
  const set = jest
    .spyOn(useGameplayStore.getState(), 'setInteractiveSession')
    .mockImplementation(() => {});
  await useQuickGameStore.getState().startInteractiveSkirmish();
  expect(useQuickGameStore.getState().error).toBeNull();
  return set.mock.calls[0]![0].getSession();
}

beforeEach(() => {
  resetCanonicalUnitService();
  useQuickGameStore.getState().clearGame();
  jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://localhost');
    const file = path.join(
      process.cwd(),
      'public',
      decodeURIComponent(url.pathname),
    );
    const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return { ok: true, status: 200, json: async () => data } as Response;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

it.each([
  ['Annihilation', undefined, undefined],
  ['CTF', 'base', 'player'],
  ['Defend', 'base', 'opponent'],
  ['Breakthrough', 'breakthrough', 'player'],
  ['ControlPoints', 'control_points', 'player'],
  ['ConvoyEscort', 'convoy', 'player'],
  ['ConvoyRaid', 'convoy', 'opponent'],
] as const)('%s records the %s mission of %s', async (type, kind, attacker) => {
  const { scenario } = setUp(type);
  const { mission, units } = (await launch()).currentState;

  expect(mission?.kind).toBe(kind);
  expect(mission?.attacker).toBe(attacker);
  if (kind) expect(scenario!.turnLimit).toBeGreaterThan(0);
  const trucks = Object.values(units).filter((u) => TRUCKS.includes(u.id));
  expect(trucks.map((u) => u.side)).toEqual(
    kind === 'convoy' ? TRUCKS.map(() => attacker) : [],
  );
  if (kind === 'convoy') expect(mission?.exit?.unitIds).toEqual(TRUCKS);
});

it('hides nothing unless it is chosen', async () => {
  setUp('Annihilation');
  expect((await launch()).config.fogOfWar).toBeUndefined();
});

it('starts a battle with hidden information far apart', async () => {
  const { scenario } = setUp('Annihilation', 'identified');
  const { config, currentState } = await launch();
  const { radius } = scenario!.mapPreset;
  expect(config).toMatchObject({
    fogOfWar: true,
    fogDetail: 'identified',
    deployRow: hiddenDeployRow(radius),
  });
  expect(Object.values(currentState.units).map((u) => u.position.r)).toEqual(
    expect.arrayContaining([radius - 1, 1 - radius]),
  );
});

it('has a convoy start on its road with hidden information too', async () => {
  const { scenario } = setUp('ConvoyEscort', 'exact');
  const session = await launch();
  const board = createRecoveredGridFromSession(session);
  for (const id of TRUCKS) {
    const { position } = session.currentState.units[id]!;
    expect(position.r).toBe(hiddenDeployRow(scenario!.mapPreset.radius));
    expect(board.hexes.get(coordToKey(position))?.terrain).toContain('road');
  }
});

it('gives a convoy trucks that can drive, outside the force totals', async () => {
  setUp('ConvoyEscort');
  const session = await launch();

  const recorded = session.units.find((u) => u.id === TRUCKS[0])!;
  expect(recorded).toMatchObject({
    unitRef: 'vehicles:flatbed-truck',
    side: GameSide.Player,
    gunnery: 4,
    piloting: 5,
  });
  const places = TRUCKS.map((id) => session.currentState.units[id]!.position);
  expect(new Set(places.map(({ q, r }) => `${q},${r}`)).size).toBe(4);
  for (const { q, r } of places)
    expect(
      Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)),
    ).toBeLessThanOrEqual(session.config.mapRadius);
  const { playerForce } = useQuickGameStore.getState().game!;
  expect(playerForce.units).toHaveLength(6);
  expect(playerForce.totalBV).toBe(3794);
});

it('reads a convoy battle back after a reload, and leaves the trucks out of the next setup', async () => {
  setUp('ConvoyRaid');
  await useQuickGameStore.getState().startBattle();
  const { game, error } = useQuickGameStore.getState();
  expect(error).toBeNull();

  const { session } = await recovery.hydrateRecoverableSessionWithReport(
    game!.events.find((e) => e.type === GameEventType.GameCreated)!.gameId,
    { getEventsForMatch: async () => game!.events },
  );
  expect(session.currentState.mission?.exit?.unitIds).toEqual(TRUCKS);
  expect(game!.opponentForce!.units.map((u) => u.instanceId)).toEqual(
    expect.arrayContaining(TRUCKS),
  );
  expect(game!.winner).not.toBeNull();
});

it('keeps only the chosen units for another game', async () => {
  setUp('ConvoyEscort');
  await launch();

  useQuickGameStore.getState().playAgain(false);

  const next = useQuickGameStore.getState().game!;
  expect(next.playerForce.units.map((u) => u.name)).toEqual([
    'Atlas AS7-D',
    'Atlas AS7-D',
  ]);
  expect(next.playerForce.totalBV).toBe(3794);
});

it('launches a battered force with its trucks', async () => {
  const game = setUp('ConvoyEscort');
  useQuickGameStore.setState({
    game: {
      ...game,
      scenario: { ...game.scenario!, modifiers: [DAMAGED_UNITS] },
    },
  });
  const session = await launch();

  expect(isBatteredForceOpening(session.units, 54321)).toBe(true);
});

it('names a generated mission scenario as the setup does', async () => {
  setUp('ConvoyRaid');
  useQuickGameStore.getState().generateScenario();
  await waitFor(() =>
    expect(useQuickGameStore.getState().isLoading).toBe(false),
  );

  expect(useQuickGameStore.getState().game!.scenario!.template.name).toBe(
    'Convoy Raid',
  );
});

/** The first seed whose scenario draws this modifier. */
function drawnWith(modifierId: string): IQuickGameInstance {
  const game = setUp('Annihilation');
  const request = { ...quickGameScenarioRequest(game, 1), maxModifiers: 4 };
  for (let seed = 1; seed < 200; seed++) {
    const scenario = scenarioGenerator.generate({ ...request, seed });
    if (scenario.modifiers.some(({ id }) => id === modifierId)) {
      const drawn = { ...game, scenario };
      useQuickGameStore.setState({ game: drawn });
      return drawn;
    }
  }
  throw new Error(`No scenario drew ${modifierId}`);
}

it.each([
  ['enemy_reinforcements', GameSide.Opponent, 4],
  ['allied_reinforcements', GameSide.Player, 5],
] as const)(
  '%s holds units back until their turn',
  async (modifier, side, turn) => {
    const { scenario } = drawnWith(modifier);
    const brought = scenario!.reinforcements!.find(
      (each) => each.side === side,
    )!;
    const wanted = brought.force.targetBV;
    expect(brought.force.totalBV).toBeGreaterThan(wanted * 0.5);
    expect(brought.force.totalBV).toBeLessThan(wanted * 1.5);
    const session = await launch();

    const late = session.units.filter(
      (unit) => unit.side === side && unit.arrivesOnTurn !== undefined,
    );
    expect(late).toHaveLength(brought.force.units.length);
    for (const { id, arrivesOnTurn } of late) {
      expect(arrivesOnTurn).toBe(turn);
      expect(session.currentState.units).not.toHaveProperty(id);
      expect(session.currentState.reinforcements).toHaveProperty(id);
    }

    useQuickGameStore.getState().playAgain(false);
    expect(useQuickGameStore.getState().game!.playerForce.units).toHaveLength(
      2,
    );
  },
);

it('plays a battle with reinforcements to its end and reads it back', async () => {
  drawnWith('enemy_reinforcements');
  await useQuickGameStore.getState().startBattle();
  const { game, error } = useQuickGameStore.getState();
  expect(error).toBeNull();
  const { session } = await recovery.hydrateRecoverableSessionWithReport(
    game!.events[0]!.gameId,
    { getEventsForMatch: async () => game!.events },
  );
  expect(session.currentState.result).toBeDefined();
  const arrived = game!.events.some(
    ({ type }) => type === GameEventType.UnitArrived,
  );
  expect(arrived).toBe(game!.turn >= 4);
});
