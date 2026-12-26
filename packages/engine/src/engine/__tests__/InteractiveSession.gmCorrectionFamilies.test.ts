/**
 * GM corrections of damage, ammunition, initiative, rescue and objective: each
 * is one recorded event that the next phase, a replay and a restart all keep.
 */
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IGameEvent,
  IGameSession,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IGmCorrectionAppliedPayload } from '@/types/gameplay/GameSessionStatusEvents';

import { createReplayBaselineDomainRegistry } from '@/lib/events/replay/ReplayBaselineDomainRegistry';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
} from '@/types/gameplay';
import { ammoDumpOrderId } from '@/types/gameplay/GameSessionStatusEvents';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { createUnitRetreatedEvent } from '@/utils/gameplay/gameEvents/statusPhysical';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';
import {
  correctableAmmoBins,
  closedToGmCorrections,
  getGmCorrectionRefusal,
} from '@/utils/gameplay/gmCorrectionRules';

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

const POINTS = Object.fromEntries(LOCATIONS.map((name) => [name, 10]));

function adapted(
  id: string,
  side: GameSide,
  q: number,
  extra: Record<string, unknown> = {},
): IAdaptedUnit {
  return {
    id,
    side,
    position: { q, r: side === GameSide.Player ? 3 : -3 },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: { ...POINTS, center_torso_rear: 5 },
    structure: POINTS,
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
    ...extra,
  } as unknown as IAdaptedUnit;
}

const vehicle = {
  unitType: 'Vehicle',
  armor: {},
  structure: {},
  vehicleInit: {
    motionType: GroundMotionType.TRACKED,
    originalCruiseMP: 4,
    armor: { [VehicleLocation.FRONT]: 20, [VehicleLocation.REAR]: 10 },
    structure: { [VehicleLocation.FRONT]: 5, [VehicleLocation.REAR]: 5 },
  },
};

const UNITS = [
  adapted('a', GameSide.Player, 0),
  adapted('c', GameSide.Player, 2, vehicle),
  adapted('b', GameSide.Opponent, 0),
];

const bin = (location: string) => ({
  binId: `${location}-0-ac-20-ammo`,
  weaponType: 'ac-20',
  location,
  maxRounds: 5,
  damagePerRound: 20,
  isExplosive: true,
});
const BIN = bin('left_torso').binId;
const OTHER_BIN = bin('right_torso').binId;

const GAME_UNITS: IGameUnit[] = UNITS.map(({ id, side }) => ({
  ...(id === 'a' && {
    ammoConstruction: [bin('left_torso'), bin('right_torso')],
  }),
  id,
  name: id,
  side,
  unitRef: id,
  pilotRef: 'default',
  gunnery: 4,
  piloting: 5,
}));

function battle(config: Partial<IGameEngineConfig> = {}) {
  return new GameEngine({
    seed: 7,
    mapRadius: 5,
    ...config,
  }).createInteractiveSession(
    UNITS.filter((u) => u.side === GameSide.Player),
    UNITS.filter((u) => u.side === GameSide.Opponent),
    GAME_UNITS,
  );
}

/** The same battle restored from its recorded events. */
function restored(
  session: InteractiveSession,
  events = session.getSession().events,
) {
  return InteractiveSession.fromLocalSessionWithUnits(
    hydrateGameSessionFromEvents(
      session.getSession().id,
      JSON.parse(JSON.stringify(events)),
    ),
    UNITS,
  );
}

/** The live state, a replay of the log and a restart must all agree. */
async function expectKept(session: InteractiveSession) {
  const { id, events, currentState } = session.getSession();
  expect(deriveState(id, events).units).toEqual(currentState.units);
  const restarted = await restored(session);
  expect(restarted.getState().units).toEqual(currentState.units);
  expect(restarted.getState().objectives).toEqual(currentState.objectives);
  expect(restarted.getState().firstMover).toBe(currentState.firstMover);
}

function expectRefused(
  session: InteractiveSession,
  correction: IGmCorrectionAppliedPayload,
  reason: RegExp,
) {
  const before = session.getSession().events.length;
  expect(() => session.applyGmCorrection(correction)).toThrow(reason);
  expect(session.getSession().events).toHaveLength(before);
}

const damage = (
  unitId: string,
  location: string,
  armor: number,
  structure: number,
) => ({ family: 'damage' as const, unitId, location, armor, structure });

describe('GM damage correction', () => {
  it('sets one location of a BattleMech and nothing else', async () => {
    const session = battle();
    const before = session.getState().units.a;
    session.applyGmCorrection(damage('a', 'left_arm', 3, 7));
    expect(session.getState().units.a).toEqual({
      ...before,
      armor: { ...before.armor, left_arm: 3 },
      structure: { ...before.structure, left_arm: 7 },
    });
    session.advancePhase();
    expect(session.getState().units.a.armor.left_arm).toBe(3);
    await expectKept(session);
  });

  it('keys rear armor apart and shares the torso structure', async () => {
    const session = battle();
    session.applyGmCorrection(damage('a', 'center_torso_rear', 1, 6));
    const unit = session.getState().units.a;
    expect(unit.armor).toMatchObject({
      center_torso: 10,
      center_torso_rear: 1,
    });
    expect(unit.structure).toMatchObject({
      center_torso: 6,
      center_torso_rear: 6,
    });
    await expectKept(session);
  });

  it('sets a vehicle location where its damage rules read it', async () => {
    const session = battle();
    session.applyGmCorrection(damage('c', VehicleLocation.FRONT, 4, 2));
    const unit = session.getState().units.c;
    expect(unit.combatState).toMatchObject({
      kind: 'vehicle',
      state: {
        armor: { [VehicleLocation.FRONT]: 4, [VehicleLocation.REAR]: 10 },
        structure: { [VehicleLocation.FRONT]: 2, [VehicleLocation.REAR]: 5 },
      },
    });
    expect(unit.armor[VehicleLocation.FRONT]).toBe(4);
    session.advancePhase();
    await expectKept(session);
  });

  it.each([
    [damage('a', 'left_arm', 10, 10), /differs/],
    [damage('a', 'left_arm', 11, 10), /Armor must be .* 0 to 10/],
    [damage('a', 'left_arm', -1, 10), /Armor must be/],
    [damage('a', 'left_arm', 1.5, 10), /Armor must be/],
    [damage('a', 'left_arm', 10, 0), /has no armor/],
    [damage('a', 'left_arm', 0, -1), /Structure must be .* 0 to 10/],
    [
      damage('a', 'head', 0, 0),
      /Structure must be .* 1 to .*only an arm or a leg/,
    ],
    [damage('a', 'left_torso', 0, 0), /only an arm or a leg/],
    [damage('c', VehicleLocation.FRONT, 0, 0), /does not destroy the unit/],
    [damage('a', 'left_arm', 10, 11), /Structure must be/],
    [damage('a', 'turret', 1, 1), /no .*location/],
    [damage('c', VehicleLocation.FRONT, 21, 5), /0 to 20/],
    [damage('c', 'left_arm', 1, 1), /no .*location/],
  ])('refuses %j and records nothing', (correction, reason) => {
    expectRefused(battle(), correction, reason);
  });

  it('destroys a limb and restores it', async () => {
    const session = battle();
    const before = session.getState().units.a;
    session.applyGmCorrection(damage('a', 'left_leg', 0, 0));
    const lost = session.getState().units.a;
    expect(lost).toMatchObject({
      destroyed: false,
      destroyedLocations: ['left_leg'],
      armor: { ...before.armor, left_leg: 0 },
      structure: { ...before.structure, left_leg: 0 },
    });
    await expectKept(session);

    session.applyGmCorrection(damage('a', 'left_leg', 4, 6));
    const back = session.getState().units.a;
    expect(back.destroyedLocations).toEqual([]);
    expect(back.armor).toEqual({ ...before.armor, left_leg: 4 });
    expect(back.structure).toEqual({ ...before.structure, left_leg: 6 });
    session.advancePhase();
    await expectKept(session);
  });

  it('restores neither a torso nor the arm that went with it', () => {
    const session = battle();
    const { id, events } = session.getSession();
    session.appendEvent({
      id: 'gone',
      gameId: id,
      sequence: events.length,
      timestamp: '2026-12-24T00:00:00.000Z',
      turn: 1,
      phase: GamePhase.Initiative,
      type: GameEventType.DamageApplied,
      payload: {
        unitId: 'a',
        location: 'left_torso',
        damage: 20,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      },
    });
    expectRefused(
      session,
      damage('a', 'left_torso', 5, 5),
      /restores only an arm or a leg/,
    );
    expectRefused(
      session,
      damage('a', 'left_arm', 5, 5),
      /went with its side torso/,
    );
  });
});

const ammo = (unitId: string, binId: string, remainingRounds: number) => ({
  family: 'ammo' as const,
  unitId,
  binId,
  remainingRounds,
});

/** One event of the initiative phase, recorded as written. */
function record(
  session: InteractiveSession,
  type: GameEventType,
  payload: unknown,
) {
  const { id, events } = session.getSession();
  session.appendEvent({
    id: `recorded-${events.length}`,
    gameId: id,
    sequence: events.length,
    timestamp: '2026-12-24T00:00:00.000Z',
    turn: 1,
    phase: GamePhase.Initiative,
    type,
    payload,
  } as IGameEvent);
}

describe('GM ammunition correction', () => {
  const bins = (session: InteractiveSession) =>
    session.getState().units.a.ammoState!;
  const LOST = 'a correction does not restore a bin';

  it('sets the rounds of one bin and nothing else', async () => {
    const session = battle();
    const before = session.getState().units.a;
    session.applyGmCorrection(ammo('a', BIN, 2));
    expect(session.getState().units.a).toEqual({
      ...before,
      ammoState: {
        ...before.ammoState,
        [BIN]: { ...before.ammoState![BIN], remainingRounds: 2 },
      },
    });
    session.advancePhase();
    expect(bins(session)[BIN].remainingRounds).toBe(2);
    await expectKept(session);
  });

  it('is what later shots draw from', async () => {
    const session = battle();
    session.applyGmCorrection(ammo('a', BIN, 1));
    record(session, GameEventType.AmmoConsumed, {
      unitId: 'a',
      binId: BIN,
      weaponType: 'ac-20',
      roundsConsumed: 1,
      roundsRemaining: 0,
    });
    expect(bins(session)[BIN].remainingRounds).toBe(0);
    // An emptied bin is not a lost one: rounds can be put back.
    session.applyGmCorrection(ammo('a', BIN, 5));
    expect(bins(session)[BIN].remainingRounds).toBe(5);
    await expectKept(session);
  });

  it('leaves a dump order of the bin as it is', () => {
    const session = battle();
    record(session, GameEventType.EquipmentSwitched, {
      unitId: 'a',
      weaponId: ammoDumpOrderId(BIN),
      on: true,
    });
    expect(bins(session)[BIN].dump).toBe('ordered');
    session.applyGmCorrection(ammo('a', BIN, 3));
    expect(bins(session)[BIN]).toMatchObject({
      remainingRounds: 3,
      dump: 'ordered',
    });
  });

  const WHOLE = 'Rounds must be a whole number, 0 to 5.';
  it.each([
    [ammo('a', BIN, 5), 'Enter a value that differs from the current one.'],
    [ammo('a', BIN, 6), WHOLE],
    [ammo('a', BIN, -1), WHOLE],
    [ammo('a', BIN, 1.5), WHOLE],
    [ammo('a', BIN, Number.NaN), WHOLE],
    [ammo('a', 'no-bin', 1), 'This unit has no such ammunition bin.'],
    [ammo('b', BIN, 1), 'This unit has no tracked ammunition.'],
  ])('refuses %j and records nothing', (correction, reason) => {
    expectRefused(battle(), correction, new RegExp(reason));
  });

  it('refuses a bin in a destroyed location', () => {
    const session = battle();
    record(session, GameEventType.DamageApplied, {
      unitId: 'a',
      location: 'left_torso',
      damage: 30,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    });
    expectRefused(
      session,
      ammo('a', BIN, 1),
      new RegExp(`in a destroyed location; ${LOST}`),
    );
    session.applyGmCorrection(ammo('a', OTHER_BIN, 1));
    expect(bins(session)[OTHER_BIN].remainingRounds).toBe(1);
  });

  it('refuses a bin that exploded', () => {
    const session = battle();
    record(session, GameEventType.AmmoExplosion, {
      unitId: 'a',
      location: 'left_torso',
      binId: BIN,
      damage: 40,
      source: 'HeatInduced',
    });
    expectRefused(
      session,
      ammo('a', BIN, 1),
      new RegExp(`has exploded; ${LOST}`),
    );
    expect(correctableAmmoBins(session.getSession(), 'a')).toEqual([
      bins(session)[OTHER_BIN],
    ]);
  });

  it('refuses a bin a critical hit destroyed', () => {
    const session = battle();
    const current = session.getSession();
    const unit = current.currentState.units.a;
    const slot = {
      slotIndex: 0,
      componentType: 'ammo' as const,
      componentName: 'AC/20 Ammo',
      ammoBinId: BIN,
      destroyed: true,
    };
    const hit: IGameSession = {
      ...current,
      currentState: {
        ...current.currentState,
        units: {
          ...current.currentState.units,
          a: { ...unit, criticalSlotManifest: { left_torso: [slot] } },
        },
      },
    };
    expect(
      getGmCorrectionRefusal(hit, session.getGrid(), ammo('a', BIN, 1)),
    ).toBe(`This ammunition bin is destroyed; ${LOST}.`);
    expect(correctableAmmoBins(hit, 'a')).toEqual([unit.ammoState![OTHER_BIN]]);
  });

  it('is accepted by the replay schema, with no extra field', () => {
    const registry = createReplayBaselineDomainRegistry();
    const read = (payload: unknown) =>
      registry.upcast(GameEventType.GmCorrectionApplied, 1, payload);
    expect(() => read(ammo('a', BIN, 0))).not.toThrow();
    expect(() => read({ ...ammo('a', BIN, 2), reason: 'x' })).toThrow();
    expect(() => read(ammo('a', BIN, -1))).toThrow();
  });
});

describe('GM initiative correction', () => {
  const player = {
    family: 'initiative' as const,
    winner: GameSide.Player,
    firstMover: GameSide.Player,
  };
  const opponent = {
    family: 'initiative' as const,
    winner: GameSide.Opponent,
    firstMover: GameSide.Opponent,
  };

  it('changes who acts for the rest of the turn', async () => {
    const session = battle({ sequencedTurns: true });
    session.advancePhase();
    session.applyGmCorrection(player);
    session.applyGmCorrection(opponent);
    session.advancePhase();
    expect(session.getState().phase).toBe(GamePhase.Movement);
    expect(getActivePhaseUnitId(session.getSession())).toBe('b');
    session.applyGmCorrection(player);
    expect(getActivePhaseUnitId(session.getSession())).toBe('a');
    expect(session.getState()).toMatchObject({
      initiativeWinner: GameSide.Player,
      firstMover: GameSide.Player,
    });
    await expectKept(session);
    const restarted = await restored(session);
    expect(getActivePhaseUnitId(restarted.getSession())).toBe('a');
    expectRefused(session, player, /differs/);
  });

  it('is refused before the roll and after a unit has acted', () => {
    const session = battle({ sequencedTurns: true });
    expectRefused(session, player, /not been rolled/);
    session.advancePhase();
    session.applyGmCorrection(player);
    session.advancePhase();
    session.passActivation('a');
    expectRefused(session, opponent, /already acted/);
  });

  it('is refused once the turn has no activations left', () => {
    const session = battle();
    while (session.getState().phase !== GamePhase.Heat) session.advancePhase();
    const { initiativeWinner } = session.getState();
    expectRefused(
      session,
      initiativeWinner === GameSide.Player ? opponent : player,
      /no unit activations left/,
    );
  });

  it('is refused while the phase would roll initiative again', () => {
    const session = battle();
    session.advancePhase();
    while (session.getState().phase !== GamePhase.Initiative)
      session.advancePhase();
    expectRefused(session, player, /not been rolled/);
  });
});

describe('GM rescue', () => {
  const rescue = (unitId: string) => ({
    family: 'rescue' as const,
    unitId,
  });

  it('takes the unit out alive and recovered', async () => {
    const session = battle();
    session.applyGmCorrection(rescue('a'));
    expect(session.getState().units.a).toMatchObject({
      hasRetreated: true,
      destroyed: false,
    });
    expect(session.getState().status).toBe(GameStatus.Active);
    session.advancePhase();
    await expectKept(session);
    expectRefused(session, rescue('a'), /left the battle/);
    session.concede(GameSide.Opponent);
    const delta = session.getOutcome().unitDeltas.find((u) => u.unitId === 'a');
    expect(delta).toMatchObject({
      exitReason: 'retreated',
      destroyed: false,
      pilotState: { killed: false },
    });
  });

  it('ends the battle as the last retreat of a side does', async () => {
    const rescued = battle();
    rescued.applyGmCorrection(rescue('b'));
    const retreated = battle();
    const { id, events } = retreated.getSession();
    retreated.appendEvent(
      createUnitRetreatedEvent(
        id,
        events.length,
        1,
        GamePhase.Initiative,
        'b',
        'north',
      ),
    );
    retreated.advancePhase();
    const ending = (session: InteractiveSession) =>
      session
        .getSession()
        .events.find((e) => e.type === GameEventType.GameEnded)?.payload;
    expect(ending(rescued)).toMatchObject({ winner: GameSide.Player });
    // Only the dice drawn differ: advancing the phase rolls initiative.
    const { winner, reason, turns } = ending(retreated) as Record<
      string,
      unknown
    >;
    expect(ending(rescued)).toMatchObject({ winner, reason, turns });
    expect(rescued.getState().status).toBe(GameStatus.Completed);
    const replayed = deriveState(id, rescued.getSession().events);
    expect(replayed.status).toBe(GameStatus.Completed);
    expect(replayed.units.b.hasRetreated).toBe(true);
  });

  it('refuses a unit linked to another', () => {
    const session = battle();
    const { id, events } = session.getSession();
    session.appendEvent({
      id: 'grapple',
      gameId: id,
      sequence: events.length,
      timestamp: '2026-12-24T00:00:00.000Z',
      turn: 1,
      phase: GamePhase.Initiative,
      type: GameEventType.PhysicalAttackResolved,
      payload: {
        attackerId: 'a',
        targetId: 'b',
        attackType: 'grapple',
        roll: 12,
        toHitNumber: 2,
        hit: true,
      },
    });
    expectRefused(session, rescue('a'), /linked .*cannot be rescued/);
    expectRefused(session, rescue('b'), /linked .*cannot be rescued/);
  });
});

async function withObjective(objectiveType = 'capture') {
  const session = battle();
  const events = session.getSession().events.map((event) =>
    event.type === GameEventType.GameCreated
      ? {
          ...event,
          payload: {
            ...event.payload,
            objectives: {
              '1,0': {
                id: 'objective-1',
                hexKey: '1,0',
                objectiveType,
                owningSide: 'neutral',
                controlSide: 'neutral',
                controlRule: 'sole-occupancy',
                holdTurnsRequired: 3,
                holdProgress: 0,
              },
            },
          },
        }
      : event,
  );
  return restored(session, events as IGameEvent[]);
}

describe('GM objective correction', () => {
  const marker = (controlSide: 'player' | 'neutral', holdProgress: number) => ({
    family: 'objective' as const,
    objectiveId: 'objective-1',
    controlSide,
    holdProgress,
  });

  it('sets the controller and hold progress', async () => {
    const session = await withObjective();
    session.applyGmCorrection(marker('player', 2));
    session.advancePhase();
    expect(session.getState().objectives?.['1,0']).toMatchObject({
      controlSide: 'player',
      holdProgress: 2,
    });
    expect(session.getState().status).toBe(GameStatus.Active);
    await expectKept(session);
  });

  it.each([
    [marker('neutral', 0), /differs/],
    [marker('player', 3), /0 to 2.*never .*wins/],
    [marker('player', -1), /0 to 2/],
    [marker('player', 0.5), /0 to 2/],
    [{ ...marker('player', 1), objectiveId: 'nowhere' }, /no such objective/i],
  ])('refuses %j', async (correction, reason) => {
    expectRefused(await withObjective(), correction, reason);
  });

  // The attacker of a Defend mission wins with every marker, held or not.
  it('gives no side the marker that decides the battle', async () => {
    expectRefused(
      await withObjective('defend'),
      marker('player', 0),
      /would decide the battle/,
    );
    const session = await withObjective('defend');
    session.applyGmCorrection({
      ...marker('player', 1),
      controlSide: 'opponent',
    });
    expect(session.getState().objectives?.['1,0'].controlSide).toBe('opponent');
  });
});

it.each([
  ['ammunition', () => battle(), ammo('a', BIN, 2)],
  [
    'objective',
    withObjective,
    {
      family: 'objective',
      objectiveId: 'objective-1',
      controlSide: 'player',
      holdProgress: 2,
    },
  ],
] as const)(
  'takes an %s correction in a battle with hidden information, closed to its players',
  async (_name, start, correction) => {
    const session = (await start()).getSession();
    const grid = battle().getGrid();
    const hidden = {
      ...session,
      config: { ...session.config, fogOfWar: true },
    };
    expect(getGmCorrectionRefusal(hidden, grid, correction)).toBeUndefined();
    expect(closedToGmCorrections(session)).toBeUndefined();
    expect(closedToGmCorrections(hidden)).toBe(
      'A battle with hidden information takes no corrections.',
    );
  },
);

describe('GM correction replay schema', () => {
  it.each([
    damage('a', 'left_arm', 0, 1),
    {
      family: 'initiative',
      winner: GameSide.Player,
      firstMover: GameSide.Opponent,
    },
    { family: 'rescue', unitId: 'a' },
    {
      family: 'objective',
      objectiveId: 'o',
      controlSide: 'neutral',
      holdProgress: 0,
    },
  ])('reads %j and refuses a reason on it', (payload) => {
    const registry = createReplayBaselineDomainRegistry();
    const read = (value: unknown) =>
      registry.upcast(GameEventType.GmCorrectionApplied, 1, value);
    expect(() => read(payload)).not.toThrow();
    expect(() => read({ ...payload, reason: 'secret' })).toThrow();
  });
});
