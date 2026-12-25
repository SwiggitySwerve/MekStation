import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { deserialize, serialize } from 'node:v8';

import type {
  IGameCreatedPayload,
  IGameSession,
  IGameState,
  IGameUnit,
  IInitiativeRolledPayload,
  IMovementDeclaredPayload,
  IPSRTriggeredPayload,
  IPSRResolvedPayload,
} from '@/types/gameplay';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
import { replayFidelityState } from '@/lib/events/replay/__tests__/replayFidelityTestState';
import { gateReplaySurfaceHistory } from '@/lib/events/replay/ReplaySurfaceGate';
import { matchLogStorage } from '@/lib/p2p/matchLogStorage';
import { SeededD6Roller, SeededRandom } from '@/simulation/core';
import {
  FiringArc,
  GameEventType,
  type GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { deployPlacementsFor } from '@/utils/gameplay/deployPlacement';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { hexDistance, hexNeighbor } from '@/utils/gameplay/hexMath';
import { generateUUID } from '@/utils/uuid';

jest.mock('@/utils/uuid', () => ({
  ...jest.requireActual('@/utils/uuid'),
  generateUUID: jest.fn(),
}));

// Producer 3 adds a complete standalone selection to the new opening and
// exposes exactly those values in folded state. Keep the old log untouched.
const expectedRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  sourceRevision: 0,
  values: { rangedPenaltyPerWound: 1, hullDownCover: 'replace' },
} as const;

const fixture = (suffix: string): Buffer =>
  readFileSync(
    path.resolve(
      'packages/engine/src/lib/events/replay/__fixtures__/legacy-psr-unfixed',
      `deep-swamp-continuation.${suffix}`,
    ),
  );
interface ICommandTrace {
  label: string;
  turn: number;
  phase: GamePhase;
  eventsBefore: number;
  eventsAfter: number;
  diceBefore: number;
  diceAfter: number;
}
interface IRollCapture {
  commands: ICommandTrace[];
  dice: { value: number; command: number }[];
  swamp: {
    sequence: number;
    roll: number;
    command: number;
    diceThroughCommand: number;
  };
}
const old = deserialize(fixture('v8')) as { session: IGameSession };
const oldRolls = JSON.parse(
  fixture('rolls.raw-json').toString(),
) as IRollCapture;
const oldStates = deserialize(fixture('command-states.v8')) as {
  eventCount: number;
  state: IGameState;
}[];

// The old/new PSR mapping. The independent journal ledger below checks
// its count; it neither edits turnEvents nor rewrites any other infinite field.
function mapPendingDeepSwamp(state: IGameState): {
  state: IGameState;
  count: number;
} {
  const mapped = deserialize(serialize(state)) as IGameState;
  let count = 0;
  for (const unit of Object.values(mapped.units)) {
    for (const psr of unit.pendingPSRs ?? []) {
      if (psr.fixedTargetNumber !== Infinity) continue;
      expect(psr.reasonCode).toBe(PSRTrigger.SwampBogDown);
      Reflect.deleteProperty(psr, 'fixedTargetNumber');
      Reflect.set(psr, 'automaticFailure', true);
      count++;
    }
  }
  return { state: mapped, count };
}

// Row 2.5.27 (F1): an interactive Lock In now also writes `hexesMoved`, the
// hexes entered along the committed path (MegaMek delta_distance), and the
// fold reads it ahead of `mpUsed`. The opening swamp walk enters 1 hex for
// 2 MP, so its event gains `"hexesMoved":1` and the walker's
// `hexesMovedThisTurn` reads 1, not 2, until the turn ends. That is the only
// movement difference.
const swampWalks = old.session.events.filter(
  (event) =>
    event.type === GameEventType.MovementDeclared &&
    event.actorId === 'player-0' &&
    (event.payload as IMovementDeclaredPayload).mode === 'walk',
);
const swampWalk = swampWalks[0];
const swampWalkIndex = old.session.events.indexOf(swampWalk);
const swampWalkPayload = swampWalk.payload as IMovementDeclaredPayload;
const swampWalkPath = swampWalkPayload.path ?? [];
const swampWalkHexes = swampWalkPath
  .slice(1)
  .reduce(
    (hexes, hex, index) => hexes + hexDistance(swampWalkPath[index], hex),
    0,
  );

let hexesMovedMappings = 0;
/**
 * The old writer added the walk's heat with the walk. A new battle adds it in
 * the Heat phase (MegaMek 48fcb2f64 HeatResolver.java:503).
 */
const swampWalkHeated = old.session.events.findIndex(
  (event) =>
    event.type === GameEventType.HeatGenerated &&
    event.turn === swampWalk.turn &&
    event.actorId === swampWalk.actorId,
);
function mapWalkHeatWaits(wanted: IGameState, eventCount: number): void {
  if (eventCount <= swampWalkIndex || eventCount > swampWalkHeated) return;
  const walker = wanted.units[swampWalkPayload.unitId];
  expect(walker.heat).toBe(swampWalkPayload.heatGenerated);
  Reflect.set(walker, 'heat', 0);
}

function mapInteractiveHexesMoved(
  state: IGameState,
  eventCount: number,
): IGameState {
  if (eventCount <= swampWalkIndex || state.turn !== swampWalk.turn)
    return state;
  hexesMovedMappings++;
  // Edit a v8 clone in place, as mapPendingDeepSwamp does: object literals
  // would carry the test realm's prototype and fail isDeepStrictEqual.
  const mapped = deserialize(serialize(state)) as IGameState;
  const walker = mapped.units[swampWalkPayload.unitId];
  expect(walker.hexesMovedThisTurn).toBe(swampWalkPayload.mpUsed);
  Reflect.set(walker, 'hexesMovedThisTurn', swampWalkHexes);
  return mapped;
}

// New launches bind each of the Atlas's two rear lasers to its own mount
// (MegaMek 48fcb2f64, CriticalSlot.java:216-218, MtfFile.java:1132-1148).
// Only change a clone of the old writer's expected data. The old-log replay
// above the live continuation test must still reproduce both original IDs.
function mapAtlasSecondLaser(
  atlas: Pick<IGameUnit, 'id' | 'criticalSlotManifest'>,
): void {
  expect(atlas.id).toBe('player-0');
  const slots = atlas.criticalSlotManifest?.center_torso;
  if (!slots) throw new Error('Missing Atlas center torso slots');
  for (const slotIndex of [10, 11]) {
    expect(slots[slotIndex]).toMatchObject({
      slotIndex,
      componentName: 'Medium Laser',
      componentType: 'weapon',
      weaponId: 'atlas-as7-d-medium-laser-3',
    });
  }
  Reflect.set(slots[11], 'weaponId', 'atlas-as7-d-medium-laser-4');
}

// New launches record every fact of a unit's construction that the battle
// reads (#3733): its mass, type, quirks and where each weapon sits. Like the
// producer stamp, they are checked and then removed from the new opening
// event; the old writer's expected states gain them here.
const launchFacts: Record<string, Partial<IGameUnit>> = {
  'player-0': {
    tonnage: 100,
    // Neither has CASE, so an explosion fires the seat (Game.java:1548).
    autoEject: true,
    unitType: UnitType.BATTLEMECH,
    unitQuirks: [
      'battle_fists_la',
      'battle_fists_ra',
      'distracting',
      'command_mech',
      'imp_com',
    ],
    weaponLocationById: {
      'atlas-as7-d-medium-laser-1': 'LEFT_ARM',
      'atlas-as7-d-medium-laser-2': 'RIGHT_ARM',
      'atlas-as7-d-lrm-20-1': 'LEFT_TORSO',
      'atlas-as7-d-srm-6-1': 'LEFT_TORSO',
      'atlas-as7-d-ac-20-1': 'RIGHT_TORSO',
      'atlas-as7-d-medium-laser-3': 'CENTER_TORSO',
      'atlas-as7-d-medium-laser-4': 'CENTER_TORSO',
    },
    weaponFirepowerById: {
      'atlas-as7-d-medium-laser-1': { damage: 5, longRange: 9 },
      'atlas-as7-d-medium-laser-2': { damage: 5, longRange: 9 },
      'atlas-as7-d-lrm-20-1': { damage: 20, longRange: 21, ammoType: 'lrm-20' },
      'atlas-as7-d-srm-6-1': { damage: 12, longRange: 9, ammoType: 'srm-6' },
      'atlas-as7-d-ac-20-1': { damage: 20, longRange: 9, ammoType: 'ac-20' },
      'atlas-as7-d-medium-laser-3': { damage: 5, longRange: 9 },
      'atlas-as7-d-medium-laser-4': { damage: 5, longRange: 9 },
    },
  },
  'opponent-1': {
    tonnage: 75,
    autoEject: true,
    unitType: UnitType.BATTLEMECH,
    unitQuirks: [
      'low_profile',
      'command_mech',
      'directional_torso_mount:RT',
      'hyper_actuator',
    ],
    weaponQuirks: { 'marauder-mad-3r-ac-5-1': ['exposed_linkage'] },
    weaponLocationById: {
      'marauder-mad-3r-ppc-1': 'LEFT_ARM',
      'marauder-mad-3r-medium-laser-1': 'LEFT_ARM',
      'marauder-mad-3r-ppc-2': 'RIGHT_ARM',
      'marauder-mad-3r-medium-laser-2': 'RIGHT_ARM',
      'marauder-mad-3r-ac-5-1': 'RIGHT_TORSO',
    },
    weaponFirepowerById: {
      'marauder-mad-3r-ppc-1': { damage: 10, longRange: 18 },
      'marauder-mad-3r-medium-laser-1': { damage: 5, longRange: 9 },
      'marauder-mad-3r-ppc-2': { damage: 10, longRange: 18 },
      'marauder-mad-3r-medium-laser-2': { damage: 5, longRange: 9 },
      'marauder-mad-3r-ac-5-1': { damage: 5, longRange: 18, ammoType: 'ac-5' },
    },
  },
};

// A fact the design lacks is left out now. The old writer stored `undefined`.
const omittedFacts = [
  'isQuad',
  // Nothing ever set it, and nothing writes it any more.
  'isPassenger',
  'weaponQuirks',
  'initiativeEquipment',
  'c3Equipment',
];

function mapLaunchFacts(state: IGameState): void {
  expect(Object.keys(state.units).sort()).toEqual(
    Object.keys(launchFacts).sort(),
  );
  for (const [unitId, unit] of Object.entries(state.units)) {
    for (const name of omittedFacts) {
      expect(Reflect.get(unit, name)).toBeUndefined();
      Reflect.deleteProperty(unit, name);
    }
    for (const [name, fact] of Object.entries(
      deserialize(serialize(launchFacts[unitId])) as object,
    )) {
      expect(Reflect.get(unit, name)).toBeUndefined();
      Reflect.set(unit, name, fact);
    }
  }
}

// A movement check is now rolled where the unit meets it (MegaMek 48fcb2f64,
// MovePathHandler.java doSkillCheckWhileMoving), so the walk command records
// the roll and the bog-down the old writer only recorded at the end of the
// phase: the same 4 dice and the same two events, moved up behind the trigger.
const rolledFrom = 1;
const oldResolved = old.session.events.findIndex(
  (event) => event.type === GameEventType.PSRResolved,
);
const oldTrigger = old.session.events.findIndex(
  (event) => event.type === GameEventType.PSRTriggered,
);
const newOrder = old.session.events.map((_, index) => index);
newOrder.splice(oldTrigger + 1, 0, ...newOrder.splice(oldResolved, 2));

// What the earlier roll changes until the old writer makes it too: the check
// is no longer pending, the walker is stuck, and the turn's events sit two
// places later.
function mapBogDownRolledOnTheWalk(wanted: IGameState, live: IGameState): void {
  const walker = wanted.units[swampWalkPayload.unitId];
  expect(walker.pendingPSRs).toHaveLength(1);
  expect(walker.isStuck).toBe(false);
  Reflect.set(walker, 'pendingPSRs', deserialize(serialize([])));
  Reflect.set(walker, 'isStuck', true);
  Reflect.set(walker, 'canUnstickByJumping', true);
  const facts = (state: IGameState) =>
    state.turnEvents.map(({ type, turn, phase, payload }) =>
      JSON.stringify({ type, turn, phase, payload }),
    );
  expect(facts(live)).toEqual(facts(wanted));
  Reflect.set(wanted, 'turnEvents', deserialize(serialize(live.turnEvents)));
}

function journalPendingCount(eventCount: number): number {
  const pending: { unitId: string; reason: string }[] = [];
  for (const event of old.session.events.slice(0, eventCount)) {
    const trigger = event.payload as IPSRTriggeredPayload;
    const resolution = event.payload as IPSRResolvedPayload;
    if (
      event.type === GameEventType.PSRTriggered &&
      trigger.fixedTargetNumber === Infinity
    ) {
      expect(trigger.reasonCode).toBe(PSRTrigger.SwampBogDown);
      pending.push({
        unitId: trigger.unitId,
        reason: trigger.reason,
      });
    } else if (
      event.type === GameEventType.PSRResolved ||
      event.type === GameEventType.UnitStuck ||
      event.type === GameEventType.UnitFell
    ) {
      for (let index = pending.length - 1; index >= 0; index--) {
        if (
          pending[index].unitId === resolution.unitId &&
          (event.type !== GameEventType.PSRResolved ||
            pending[index].reason === resolution.reason)
        )
          pending.splice(index, 1);
      }
    }
  }
  return pending.length;
}

const originalClone = Object.getOwnPropertyDescriptor(
  globalThis,
  'structuredClone',
);
beforeAll(() => {
  Object.defineProperty(globalThis, 'structuredClone', {
    configurable: true,
    writable: true,
    value: <T>(value: T): T => deserialize(serialize(value)) as T,
  });
});
afterAll(() => {
  if (originalClone)
    Object.defineProperty(globalThis, 'structuredClone', originalClone);
  else Reflect.deleteProperty(globalThis, 'structuredClone');
});
afterEach(async () => {
  await matchLogStorage.flushPendingWrites();
  matchLogStorage.close();
  jest.useRealTimers();
});

it('checks the immutable old-writer continuation provenance and bytes', () => {
  const provenance = JSON.parse(fixture('provenance.json').toString()) as {
    mainSha: string;
    files: Record<string, { bytes: number; sha256: string }>;
  };
  expect(provenance.mainSha).toBe('c33afb8cb7eed3425eacee707648ff5203d75e6f');
  for (const [name, expected] of Object.entries(provenance.files)) {
    const bytes = fixture(name.replace('deep-swamp-continuation.', ''));
    expect(bytes.length).toBe(expected.bytes);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(
      expected.sha256,
    );
  }
});

it('replays the old c33afb8 log, which has no hexesMoved, to every recorded command state', () => {
  expect(swampWalkPayload).not.toHaveProperty('hexesMoved');
  oldRolls.commands.forEach((expected, command) => {
    const replayed = hydrateGameSessionFromEvents(
      old.session.id,
      old.session.events.slice(0, expected.eventsAfter),
    ).currentState;
    expect(
      isDeepStrictEqual(
        replayFidelityState(replayed),
        replayFidelityState(oldStates[command].state),
      ),
    ).toBe(true);
    // The mpUsed fallback: the walker keeps the old writer's 2 in turn 1.
    if (expected.eventsAfter > swampWalkIndex && replayed.turn === 1)
      expect(replayed.units['player-0'].hexesMovedThisTurn).toBe(2);
  });
});

// Commands up to the end of the swamp turn still match the old recording. The
// turn after it opens with tied initiative, which is now rolled again
// (TurnOrdered.java:512-547), so later turns have their own recording.
const lastSharedCommand = oldRolls.swamp.command;
const sharedEvents = oldRolls.commands[lastSharedCommand].eventsAfter;

it('preserves all four interactive swamp draws and replays every later turn', async () => {
  matchLogStorage.close();
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    writable: true,
    value: new IDBFactory(),
  });
  jest.useFakeTimers({
    now: new Date(old.session.createdAt),
    doNotFake: [
      'performance',
      'setTimeout',
      'clearTimeout',
      'setImmediate',
      'clearImmediate',
      'nextTick',
      'queueMicrotask',
    ],
  });
  let nextId = -1;
  jest.mocked(generateUUID).mockImplementation(() => {
    if (nextId++ === -1) return old.session.id;
    if (nextId > sharedEvents) return `swamp-live-${nextId}`;
    const event = old.session.events[nextId - 1];
    jest.setSystemTime(new Date(event.timestamp));
    return event.id;
  });
  const adapted = [
    ['player-0', GameSide.Player, '2-star-league/standard/Atlas AS7-D.json'],
    [
      'opponent-1',
      GameSide.Opponent,
      '3-succession-wars/standard/Marauder MAD-3R.json',
    ],
  ].map(([id, side, design]) => ({
    ...adaptUnitFromData(
      JSON.parse(
        readFileSync(
          path.resolve('public/data/units/battlemechs', design),
          'utf8',
        ),
      ),
      { side: side as GameSide },
    ),
    id,
  }));
  const units = adapted.map((unit, index) => ({
    id: unit.id,
    name: unit.id,
    side: unit.side,
    unitRef: index === 0 ? 'atlas-as7-d' : 'marauder-mad-3r',
    pilotRef: 'Veteran',
    gunnery: 2,
    piloting: 5,
  }));
  const placement = deployPlacementsFor(units)[0];
  const destination = hexNeighbor(placement.position, placement.facing);
  const key = `${destination.q},${destination.r}`;
  const grid = createMinimalGrid(7);
  const hex = grid.hexes.get(key);
  if (!hex) throw new Error('Swamp destination missing');
  grid.hexes.set(key, {
    ...hex,
    terrain: JSON.stringify([{ type: TerrainType.Swamp, level: 2 }]),
  });
  const seeded = new SeededD6Roller(8);
  const dice: number[] = [];
  let command = -1;
  const draw = (): number => {
    const value = seeded.rollD6();
    dice.push(value);
    return value;
  };
  const session = new InteractiveSession(
    7,
    30,
    new SeededRandom(8),
    grid,
    [adapted[0]],
    [adapted[1]],
    units,
    {},
    draw,
    [],
    ['elimination'],
    8,
  );
  await persistInteractiveLaunchRecoveryLog(session.getSession());
  for (const expected of oldRolls.commands) {
    command++;
    expect(session.getState().turn).toBe(expected.turn);
    expect(session.getState().phase).toBe(expected.phase);
    const shared = command <= lastSharedCommand;
    // Between the walk and the end of its turn the live battle is ahead of
    // the old writer by the bog-down roll: two events and four dice.
    const ahead = command >= rolledFrom && command < lastSharedCommand;
    const diceAfter = ahead
      ? oldRolls.swamp.diceThroughCommand
      : expected.diceAfter;
    if (shared) {
      expect(session.getSession().events).toHaveLength(
        expected.eventsBefore + (command > rolledFrom ? 2 : 0),
      );
      expect(dice).toHaveLength(
        command > rolledFrom
          ? oldRolls.swamp.diceThroughCommand
          : expected.diceBefore,
      );
    }
    if (expected.label === 'walk into swamp level 2') {
      session.applyMovement(
        'player-0',
        destination,
        placement.facing,
        MovementType.Walk,
        [placement.position, destination],
      );
    } else if (expected.label.includes(' attacks ')) {
      const [, attackerId, targetId] =
        /: (.+) attacks (.+)$/.exec(expected.label) ?? [];
      const state = session.getState();
      const range = hexDistance(
        state.units[attackerId].position,
        state.units[targetId].position,
      );
      const weapons = session
        .getUnitWeapons(attackerId)
        .filter(
          (weapon) =>
            !weapon.destroyed &&
            weapon.longRange >= range &&
            (!weapon.mountingArc || weapon.mountingArc === FiringArc.Front),
        )
        .sort((a, b) => a.damage - b.damage || a.id.localeCompare(b.id))
        .slice(0, 2);
      session.applyAttack(
        attackerId,
        targetId,
        weapons.map((weapon) => weapon.id),
      );
    } else if (expected.label.startsWith('concede'))
      session.concede(GameSide.Player);
    else session.advancePhase();
    if (shared) {
      expect(dice).toHaveLength(diceAfter);
      expect(dice).toEqual(
        oldRolls.dice.slice(0, diceAfter).map((die) => die.value),
      );
      expect(session.getSession().events).toHaveLength(
        expected.eventsAfter + (ahead ? 2 : 0),
      );
      const mapped = mapPendingDeepSwamp(oldStates[command].state);
      mapAtlasSecondLaser(mapped.state.units['player-0']);
      mapLaunchFacts(mapped.state);
      expect(mapped.state).not.toHaveProperty('rangedRules');
      Reflect.set(
        mapped.state,
        'rangedRules',
        deserialize(serialize(expectedRules.values)),
      );
      // A new battle loses both armor arcs with a torso, counts a melee hit once
      // in its phase, meets mines on the way and adds a move's heat in the Heat
      // phase; the old log had none of these.
      expect(mapped.state).not.toHaveProperty('wholeTorsoLoss');
      expect(mapped.state).not.toHaveProperty('meleeDamageOnce');
      expect(mapped.state).not.toHaveProperty('minesMetOnTheWay');
      expect(mapped.state).not.toHaveProperty('movementHeatWaits');
      Reflect.set(mapped.state, 'wholeTorsoLoss', true);
      Reflect.set(mapped.state, 'meleeDamageOnce', true);
      Reflect.set(mapped.state, 'minesMetOnTheWay', true);
      Reflect.set(mapped.state, 'movementHeatWaits', true);
      expect(mapped.count).toBe(journalPendingCount(expected.eventsAfter));
      const wanted = mapInteractiveHexesMoved(
        mapped.state,
        expected.eventsAfter,
      );
      if (ahead) mapBogDownRolledOnTheWalk(wanted, session.getState());
      mapWalkHeatWaits(wanted, expected.eventsAfter);
      expect(
        isDeepStrictEqual(wanted, deserialize(serialize(session.getState()))),
      ).toBe(true);
    }
    await matchLogStorage.flushPendingWrites();
    const records = await matchLogStorage.getEventRecordsForMatch(
      session.getSession().id,
    );
    const loaded = gateReplaySurfaceHistory(
      records.map((row) => row.event),
      {
        surfaceId: 'deep-swamp-continuation',
        streamId: session.getSession().id,
        formatId: 'match-log-idb',
        formatVersion: 2,
      },
    );
    expect(loaded.kind === 'blocked' ? loaded.blockedEvents : []).toEqual([]);
    if (loaded.kind !== 'accepted')
      throw new Error('Production journal refused');
    expect(loaded.events).toHaveLength(session.getSession().events.length);
    expect(
      isDeepStrictEqual(
        replayFidelityState(
          hydrateGameSessionFromEvents(session.getSession().id, loaded.events)
            .currentState,
        ),
        replayFidelityState(session.getState()),
      ),
    ).toBe(true);
  }
  expect(oldRolls.commands[oldRolls.swamp.command]).toMatchObject({
    diceBefore: 4,
    diceAfter: 8,
  });
  expect(dice.slice(4, 8)).toEqual([4, 3, 5, 2]);
  const events = session.getSession().events;
  expect(events[oldTrigger + 1].payload).toMatchObject({
    automaticFailure: true,
    passed: false,
    roll: 9,
  });
  expect(events[19].payload).not.toHaveProperty('targetNumber');
  // Compare every value after mapping just the initiative bonus, the two PSR
  // targets, the walk's hex count, and the second laser in the new launch
  // manifest.
  expect(swampWalks).toHaveLength(1);
  expect(swampWalk.sequence).toBe(5);
  expect(swampWalkPayload.mpUsed).toBe(2);
  expect(swampWalkHexes).toBe(1);
  expect(hexesMovedMappings).toBe(5);
  let changedEvents = 0;
  const expectedText = `[${old.session.events
    .slice(0, sharedEvents)
    .map((event) => {
      const line = JSON.stringify(event);
      if (event.type === GameEventType.GameCreated) {
        changedEvents++;
        const expected = deserialize(serialize(event)) as typeof event;
        mapAtlasSecondLaser((expected.payload as IGameCreatedPayload).units[0]);
        return JSON.stringify(expected);
      }
      if (event.type === GameEventType.InitiativeRolled) {
        changedEvents++;
        // Both designs have the Command 'Mech quirk, worth 1 on initiative.
        const payload = event.payload as IInitiativeRolledPayload;
        return JSON.stringify({
          ...event,
          payload: {
            ...payload,
            playerModifier: 1,
            playerTotal: payload.playerRoll + 1,
            opponentModifier: 1,
            opponentTotal: payload.opponentRoll + 1,
          },
        });
      }
      if (event === swampWalk) {
        changedEvents++;
        expect(line.endsWith('"heatGenerated":1}}')).toBe(true);
        return `${line.slice(0, -2)},"hexesMoved":${swampWalkHexes}}}`;
      }
      if (
        event.type === GameEventType.PSRTriggered &&
        (event.payload as IPSRTriggeredPayload).fixedTargetNumber === Infinity
      ) {
        changedEvents++;
        return line.replace(
          '"fixedTargetNumber":null',
          '"automaticFailure":true',
        );
      }
      if (
        event.type === GameEventType.PSRResolved &&
        (event.payload as IPSRResolvedPayload).targetNumber === Infinity
      ) {
        changedEvents++;
        return line.replace('"targetNumber":null', '"automaticFailure":true');
      }
      return line;
    })
    .join(',')}]`;
  expect(changedEvents).toBe(5);
  // The roll and the bog-down move up behind their trigger; ids, sequences and
  // clock readings are handed out by position.
  const oldOrder = JSON.parse(expectedText) as typeof events;
  const expectedEvents = oldOrder.map((place, index) => {
    const source = oldOrder[newOrder[index]];
    return {
      ...source,
      id: place.id,
      sequence: place.sequence,
      timestamp: place.timestamp,
      // Only the two moved events now happen in the movement phase.
      phase:
        newOrder[index] === oldResolved || newOrder[index] === oldResolved + 1
          ? oldOrder[oldTrigger].phase
          : source.phase,
    };
  });
  // Only the producer stamp, its verified rule selection, the torso, melee, mine and heat rules and
  // the units' construction facts are new.
  const stripped = JSON.parse(JSON.stringify(events)) as typeof events;
  const opening = stripped[0].payload as IGameCreatedPayload;
  expect(opening.replayFidelityVersion).toBe(3);
  expect(opening.config.houseRules).toStrictEqual(expectedRules);
  expect(opening.wholeTorsoLoss).toBe(true);
  expect(opening.meleeDamageOnce).toBe(true);
  expect(opening.minesMetOnTheWay).toBe(true);
  expect(opening.movementHeatWaits).toBe(true);
  Reflect.deleteProperty(opening, 'replayFidelityVersion');
  Reflect.deleteProperty(opening, 'wholeTorsoLoss');
  Reflect.deleteProperty(opening, 'meleeDamageOnce');
  Reflect.deleteProperty(opening, 'minesMetOnTheWay');
  Reflect.deleteProperty(opening, 'movementHeatWaits');
  Reflect.deleteProperty(opening.config, 'houseRules');
  for (const unit of opening.units) {
    expect(unit).toMatchObject(launchFacts[unit.id]);
    for (const name of Object.keys(launchFacts[unit.id]))
      Reflect.deleteProperty(unit, name);
  }
  // The order of a record's fields carries nothing, so compare the values.
  expect(stripped.slice(0, sharedEvents)).toStrictEqual(expectedEvents);
  expect({
    dice: dice.slice(8),
    events: stripped
      .slice(sharedEvents)
      .map(({ sequence, type, turn, phase, actorId, payload }) => ({
        sequence,
        type,
        turn,
        phase,
        actorId,
        payload,
      })),
  }).toMatchSnapshot();
  expect(session.getState().status).toBe(GameStatus.Completed);
});
