/**
 * A Quick Game battle modifier listed on the review screen changes the battle.
 */
import '@/lib/p2p/localBattleHost';
import type { IAdaptedUnit } from '@/engine/types';

import { deriveQuickGameResults } from '@/components/quickgame/quickGameResults.derived';
import {
  DAMAGED_UNITS,
  EXTREME_HEAT,
  MINEFIELD,
  NIGHT_BATTLE,
} from '@/constants/scenario/modifiers';
import { loadFactionForces } from '@/constants/scenario/rats/factionForces';
import { finishSpectatorBattle } from '@/engine/spectatorTurn';
import { scenarioGenerator } from '@/services/generators';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  Facing,
  GameEventType,
  GameSide,
  LockState,
  MovementType,
  type IAttackDeclaredPayload,
  type IGameSession,
  type IHeatPayload,
} from '@/types/gameplay';
import {
  createQuickGameInstance,
  createQuickGameUnit,
  QuickGameStep,
} from '@/types/quickgame';
import { Era } from '@/types/temporal/Era';
import { isPublishedBattleHistory } from '@/utils/gameplay/battleOpening';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { FORCED_WITHDRAWAL } from '@/utils/gameplay/morale';
import { TURN_LIMIT_BY_DAMAGE } from '@/utils/gameplay/turnLimitOutcome';

import { useQuickGameStore } from '../useQuickGameStore';
import * as quickGameHelpers from '../useQuickGameStore.helpers';

jest.mock('@/engine/InteractiveSession.persistence', () => ({
  ...jest.requireActual<
    typeof import('@/engine/InteractiveSession.persistence')
  >('@/engine/InteractiveSession.persistence'),
  persistInteractiveLaunchRecoveryLog: jest.fn(async () => {}),
}));

jest.mock('../useQuickGameStore.helpers', () => {
  const actual = jest.requireActual<
    typeof import('../useQuickGameStore.helpers')
  >('../useQuickGameStore.helpers');
  return { __esModule: true, ...actual };
});

/** A 100-ton BattleMech with one medium laser and no movement. */
function laserMech(id: string, side: GameSide): IAdaptedUnit {
  const locations = {
    head: 9,
    center_torso: 31,
    left_torso: 22,
    right_torso: 22,
    left_arm: 17,
    right_arm: 17,
    left_leg: 21,
    right_leg: 21,
  };
  return {
    id,
    side,
    position: { q: 0, r: side === GameSide.Player ? -1 : 1 },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: { ...locations },
    structure: { ...locations },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [
      {
        id: `${id}-ml`,
        name: 'Medium Laser',
        shortRange: 3,
        mediumRange: 6,
        longRange: 9,
        damage: 5,
        heat: 3,
        minRange: 0,
        ammoPerTon: -1,
        destroyed: false,
      },
    ],
    walkMP: 0,
    runMP: 0,
    jumpMP: 0,
  };
}

function reviewedGame() {
  const game = createQuickGameInstance();
  const unit = () =>
    createQuickGameUnit({
      sourceUnitId: 'atlas-as7-d',
      name: 'Atlas AS7-D',
      chassis: 'Atlas',
      variant: 'AS7-D',
      bv: 1897,
      tonnage: 100,
      gunnery: 4,
      piloting: 5,
      maxArmor: {},
      maxStructure: {},
    });
  const force = (name: string) => ({
    name,
    units: [unit()],
    totalBV: 1897,
    totalTonnage: 100,
  });
  game.step = QuickGameStep.Review;
  game.playerForce = force('Player');
  game.opponentForce = force('Opponent');
  const scenario = scenarioGenerator.generate({
    playerBV: 1897,
    playerUnitCount: 1,
    difficulty: 1,
    maxModifiers: 0,
    allowNegativeModifiers: true,
    faction: 'PIR',
    era: Era.LATE_SUCCESSION_WARS,
  });
  game.scenario = {
    ...scenario,
    // Small enough that the deployment edges are within laser range.
    mapPreset: { ...scenario.mapPreset, radius: 3 },
    turnLimit: 3,
    modifiers: [NIGHT_BATTLE, EXTREME_HEAT],
  };
  return game;
}

/** To-hit modifiers of the first shot and the cooling of the first heat phase. */
function battleFacts(session: IGameSession) {
  const attack = session.events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  )?.payload as IAttackDeclaredPayload;
  const cooling = session.events.find(
    (event) => event.type === GameEventType.HeatDissipated,
  )?.payload as IHeatPayload;
  return {
    conditions: session.config.environmentalConditions,
    light: attack.modifiers.find((m) => m.name === 'Light Conditions')?.value,
    environmentalCooling: cooling.breakdown?.environmentalModifier,
  };
}

const applied = {
  conditions: expect.objectContaining({
    light: 'night',
    temperature: 'extreme_heat',
  }),
  light: 2,
  environmentalCooling: -2,
};

beforeAll(loadFactionForces);

describe('Quick Game battle modifiers reach the battle', () => {
  beforeEach(() => {
    useQuickGameStore.getState().clearGame();
    useQuickGameStore.setState({
      game: reviewedGame(),
      seedOverride: 4242,
      isLoading: false,
    });
    jest
      .spyOn(quickGameHelpers, 'adaptUnits')
      .mockImplementation(async (units, side) =>
        units.map((unit) => laserMech(unit.instanceId, side)),
      );
  });

  afterEach(() => {
    useQuickGameStore.getState().clearGame();
    jest.restoreAllMocks();
  });

  it('in an auto-resolved battle', async () => {
    const setSession = jest
      .spyOn(useGameplayStore.getState(), 'setSession')
      .mockImplementation(() => {});

    await useQuickGameStore.getState().startBattle();

    expect(useQuickGameStore.getState().error).toBeNull();
    expect(battleFacts(setSession.mock.calls[0][0])).toEqual(applied);
  });

  it('in a played skirmish', async () => {
    const setInteractive = jest
      .spyOn(useGameplayStore.getState(), 'setInteractiveSession')
      .mockImplementation(() => {});

    await useQuickGameStore.getState().startInteractiveSkirmish();

    expect(useQuickGameStore.getState().error).toBeNull();
    const session = finishSpectatorBattle(setInteractive.mock.calls[0][0]);
    expect(battleFacts(session)).toEqual(applied);
  });

  it("under the player's own choice of light", async () => {
    useQuickGameStore.getState().setScenarioConfig({
      conditions: { light: 'pitch_black', gravity: 1.2 },
    });
    const setInteractive = jest
      .spyOn(useGameplayStore.getState(), 'setInteractiveSession')
      .mockImplementation(() => {});

    await useQuickGameStore.getState().startInteractiveSkirmish();

    const session = finishSpectatorBattle(setInteractive.mock.calls[0][0]);
    expect(battleFacts(session)).toEqual({
      ...applied,
      conditions: expect.objectContaining({
        light: 'pitch_black',
        gravity: 1.2,
        temperature: 'extreme_heat',
      }),
      light: 4,
    });
  });

  it('as hidden mines between the forces, with the rules the player chose', async () => {
    const game = reviewedGame();
    useQuickGameStore.setState({
      game: {
        ...game,
        scenario: {
          ...game.scenario!,
          mapPreset: { ...game.scenario!.mapPreset, radius: 7 },
          modifiers: [MINEFIELD],
        },
      },
    });
    const optionalRules = [FORCED_WITHDRAWAL, TURN_LIMIT_BY_DAMAGE];
    useQuickGameStore.getState().setScenarioConfig({ optionalRules });
    const setInteractive = jest
      .spyOn(useGameplayStore.getState(), 'setInteractiveSession')
      .mockImplementation(() => {});

    await useQuickGameStore.getState().startInteractiveSkirmish();

    const { config, currentState } =
      setInteractive.mock.calls[0][0].getSession();
    expect(config.optionalRules).toEqual(optionalRules);
    const fields = Object.entries(currentState.minefields ?? {});
    expect(fields).toHaveLength(8);
    for (const [key, field] of fields) {
      expect(field).toMatchObject({ density: 10, hidden: true });
      expect(Math.abs(Number(key.split(',')[1]))).toBeLessThan(4);
    }
  });

  it('as a Battered Force that starts, saves and reopens damaged', async () => {
    const game = reviewedGame();
    game.scenario = { ...game.scenario!, modifiers: [DAMAGED_UNITS] };
    useQuickGameStore.setState({ game });
    const setInteractive = jest
      .spyOn(useGameplayStore.getState(), 'setInteractiveSession')
      .mockImplementation(() => {});

    await useQuickGameStore.getState().startInteractiveSkirmish();

    const interactive = setInteractive.mock.calls[0][0];
    const start = interactive.getSession();
    const [mine] = game.playerForce.units;
    const [theirs] = game.opponentForce!.units;
    const total = (armor: Readonly<Record<string, number>>) =>
      Object.values(armor).reduce((sum, points) => sum + points, 0);
    const { armor, structure } = start.currentState.units[mine.instanceId];
    const whole = laserMech('whole', GameSide.Player);
    // 10-30% of 160 armor points.
    expect(total(whole.armor) - total(armor)).toBeGreaterThanOrEqual(16);
    expect(total(whole.armor) - total(armor)).toBeLessThanOrEqual(48);
    expect(structure).toEqual(whole.structure);
    expect(start.currentState.units[theirs.instanceId].armor).toEqual(
      whole.armor,
    );
    expect(
      deriveQuickGameResults(start, game).unitConditions.get(mine.instanceId)
        ?.damage?.armorDamagePercent,
    ).toBe(0);

    const finished = finishSpectatorBattle(interactive);
    expect(isPublishedBattleHistory(finished.id, finished.events)).toBe(true);
    const reopened = hydrateGameSessionFromEvents(
      finished.id,
      JSON.parse(JSON.stringify(finished.events.slice(0, 1))),
    );
    expect(reopened.currentState.units[mine.instanceId].armor).toEqual(armor);
  });
});
