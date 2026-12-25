/**
 * A GM correction is one recorded event, so the live battle, the next game
 * action and a replay of the log all hold the corrected values.
 */
import type { IWeapon } from '@/simulation/ai/types';
import type { IGameUnit } from '@/types/gameplay/GameSessionInterfaces';

import { createReplayBaselineDomainRegistry } from '@/lib/events/replay/ReplayBaselineDomainRegistry';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import type { IAdaptedUnit, IGameEngineConfig } from '../types';

import { GameEngine } from '../GameEngine';
import { InteractiveSession } from '../InteractiveSession';

const LOCATIONS = [
  'head',
  'center_torso',
  'left_torso',
  'right_torso',
  'left_arm',
  'right_arm',
  'left_leg',
  'right_leg',
] as const;

function adapted(id: string, side: GameSide, r: number): IAdaptedUnit {
  const points = Object.fromEntries(LOCATIONS.map((name) => [name, 10]));
  return {
    id,
    side,
    position: { q: 0, r },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: points,
    structure: points,
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: 'pending',
    weapons: [] as IWeapon[],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  } as unknown as IAdaptedUnit;
}

const gameUnit = (id: string, side: GameSide): IGameUnit => ({
  id,
  name: id,
  side,
  unitRef: id,
  pilotRef: 'default',
  gunnery: 4,
  piloting: 5,
});

function battle(config: Partial<IGameEngineConfig> = {}) {
  return new GameEngine({
    seed: 7,
    mapRadius: 5,
    ...config,
  }).createInteractiveSession(
    [adapted('a', GameSide.Player, 3)],
    [adapted('b', GameSide.Opponent, -3)],
    [gameUnit('a', GameSide.Player), gameUnit('b', GameSide.Opponent)],
  );
}

const moved = {
  family: 'position-facing' as const,
  unitId: 'a',
  position: { q: 2, r: -1 },
  facing: Facing.Southeast,
  secondaryFacing: Facing.Southeast,
};

describe('GM battle corrections', () => {
  it('records heat and position as events that the next action and a replay keep', () => {
    const session = battle();
    session.applyGmCorrection({ family: 'heat', unitId: 'a', heat: 12 });
    session.applyGmCorrection(moved);
    const corrections = session
      .getSession()
      .events.filter((e) => e.type === GameEventType.GmCorrectionApplied);
    // A local battle adds its random-draw position to every payload.
    expect(corrections).toMatchObject([
      { payload: { family: 'heat', unitId: 'a', heat: 12 } },
      { payload: moved },
    ]);
    expect(corrections.map((e) => 'reason' in e.payload)).toEqual([
      false,
      false,
    ]);

    session.advancePhase();
    const live = session.getState().units.a;
    expect(live).toMatchObject({
      heat: 12,
      position: { q: 2, r: -1 },
      facing: Facing.Southeast,
      secondaryFacing: Facing.Southeast,
    });
    const { id, events } = session.getSession();
    expect(deriveState(id, events).units.a).toEqual(live);
  });

  it.each<[string, Parameters<typeof battle>[0], boolean?]>([
    ['a plain battle', {}],
    [
      'a battle with hidden information, corrected before that was refused',
      {},
      true,
    ],
    [
      'a recorded-rules battle',
      {
        houseRules: reviewHouseRules({
          ...DEFAULT_HOUSE_RULES_DRAFT,
          revision: 1,
        }).recorded,
      },
    ],
  ])('survives a restart of %s', async (_name, config, hidden = false) => {
    const units = [
      adapted('a', GameSide.Player, 3),
      adapted('b', GameSide.Opponent, -3),
    ];
    const session = battle(config);
    session.applyGmCorrection({ family: 'heat', unitId: 'a', heat: 12 });
    session.applyGmCorrection(moved);

    const stored = JSON.parse(JSON.stringify(session.getSession().events));
    stored[0].payload.config.fogOfWar = hidden;
    const restarted = await InteractiveSession.fromLocalSessionWithUnits(
      hydrateGameSessionFromEvents(session.getSession().id, stored),
      units,
    );
    expect(restarted.getState().units.a).toEqual(session.getState().units.a);

    for (let step = 0; step < 6; step++) restarted.advancePhase();
    const cooled = restarted
      .getSession()
      .events.find((e) => e.type === GameEventType.HeatDissipated);
    expect(cooled?.payload).toMatchObject({ unitId: 'a', newTotal: 2 });
    expect(restarted.getState().units.a.position).toEqual(moved.position);
  });

  it.each([
    [{ family: 'heat', unitId: 'nobody', heat: 1 }, /not in this battle/],
    [{ family: 'heat', unitId: 'a', heat: -1 }, /whole number, 0 or more/],
    [{ family: 'heat', unitId: 'a', heat: 1.5 }, /whole number, 0 or more/],
    [{ ...moved, position: { q: 6, r: 0 } }, /not on the map/],
    [{ ...moved, facing: 6 as Facing }, /facing/i],
  ] as const)('refuses %j and records nothing', (correction, reason) => {
    const session = battle();
    const before = session.getSession().events.length;
    expect(() => session.applyGmCorrection(correction)).toThrow(reason);
    expect(session.getSession().events).toHaveLength(before);
  });

  it('refuses a hex another unit holds', () => {
    const session = battle();
    const { position } = session.getState().units.b;
    expect(() => session.applyGmCorrection({ ...moved, position })).toThrow(
      /already holds/,
    );
  });

  it('refuses a correction once the battle is over', () => {
    const session = battle();
    session.concede(GameSide.Player);
    expect(() =>
      session.applyGmCorrection({ family: 'heat', unitId: 'a', heat: 1 }),
    ).toThrow(/not in play/);
  });

  it('has a replay schema that refuses a private GM reason', () => {
    const registry = createReplayBaselineDomainRegistry();
    const read = (payload: unknown) =>
      registry.upcast(GameEventType.GmCorrectionApplied, 1, payload);
    expect(() => read(moved)).not.toThrow();
    expect(() => read({ family: 'heat', unitId: 'a', heat: 3 })).not.toThrow();
    expect(() =>
      read({ family: 'heat', unitId: 'a', heat: 3, reason: 'secret' }),
    ).toThrow();
  });
});
