import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type {
  IEventMessage,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { filterEventForPlayer } from '@/lib/multiplayer/server/fogOfWar';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { resetNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  GamePhase,
  GameSide,
  Facing,
  MovementType,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import {
  createCriticalHitEvent,
  createCriticalHitResolvedEvent,
} from '@/utils/gameplay/gameEvents/statusCritical';
import { deriveState } from '@/utils/gameplay/gameState';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { buildMatchHostBootstrapFromMeta } from '../matchUnitBootstrap';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';
import { recordOnHost } from './viewerHead.test-helpers';

// B14 seam: this suite pins the existing per-viewer fog filter beneath the
// B14 refusal. Production has no per-viewer reveal projection and refuses.
jest.mock('@/lib/multiplayer/server/fogMatchAdmission', () => ({
  ...jest.requireActual<
    typeof import('@/lib/multiplayer/server/fogMatchAdmission')
  >('@/lib/multiplayer/server/fogMatchAdmission'),
  noPerViewerRevealProjection: () => false,
  matchLacksRevealProjection: async () => false,
}));

interface IRecordedSend {
  parsed: IServerMessage;
}

function makeSocket(): IMatchSocket & { sent: IRecordedSend[] } {
  const sent: IRecordedSend[] = [];
  let closed = false;
  return {
    send(data: string) {
      sent.push({ parsed: JSON.parse(data) as IServerMessage });
    },
    close() {
      closed = true;
    },
    get readyState() {
      return closed ? 3 : 1;
    },
    sent,
  } as IMatchSocket & { sent: IRecordedSend[] };
}

function makeUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  };
}

async function nextSequence(store: InMemoryMatchStore, matchId: string) {
  const events = await store.getEvents(matchId, 0);
  return Math.max(-1, ...events.map((event) => event.sequence)) + 1;
}

function movementLockedEvent(unitId: string, sequence: number): IGameEvent {
  return {
    id: `evt-${unitId}-${sequence}`,
    gameId: 'match-fog-host',
    sequence,
    timestamp: '2026-04-30T00:00:00.000Z',
    type: GameEventType.MovementLocked,
    turn: 1,
    phase: GamePhase.Movement,
    actorId: unitId,
    visibility: 'observer-visible',
    payload: { unitId },
  };
}

function movementDeclaredEvent(
  unitId: string,
  sequence: number,
  to: { q: number; r: number },
): IGameEvent {
  return {
    id: `evt-move-${unitId}-${sequence}`,
    gameId: 'match-fog-host',
    sequence,
    timestamp: '2026-04-30T00:00:00.000Z',
    type: GameEventType.MovementDeclared,
    turn: 1,
    phase: GamePhase.Movement,
    actorId: unitId,
    visibility: 'actor-only',
    payload: {
      unitId,
      from: { q: -2, r: 5 },
      to,
      facing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 1,
      heatGenerated: 0,
    },
  };
}

function attackResolvedEvent(
  attackerId: string,
  targetId: string,
  sequence: number,
): IGameEvent {
  return {
    id: `evt-attack-${sequence}`,
    gameId: 'match-fog-host',
    sequence,
    timestamp: '2026-04-30T00:00:00.000Z',
    type: GameEventType.AttackResolved,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    actorId: attackerId,
    visibility: 'target-visible',
    payload: {
      attackerId,
      targetId,
      weaponId: 'medium-laser-1',
      roll: 8,
      toHitNumber: 7,
      hit: true,
      location: 'center_torso',
      damage: 5,
      heat: 3,
      attackerArc: 'front',
      ammoBinId: null,
      rolls: [3, 5, 2, 6],
    },
  };
}

async function makeHost(
  fogOfWar: boolean,
  units: readonly IGameUnit[] = [
    makeUnit('player-scout', GameSide.Player),
    ...Array.from({ length: 22 }, (_, i) =>
      makeUnit(`opp-${i}`, GameSide.Opponent),
    ),
  ],
) {
  const store = new InMemoryMatchStore({ quiet: true });
  const matchId = 'match-fog-host';
  const now = '2026-04-30T00:00:00.000Z';
  await store.createMatch({
    matchId,
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host', 'pid_opp'],
    sideAssignments: [
      { playerId: 'pid_host', side: 'player' },
      { playerId: 'pid_opp', side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 25, turnLimit: 5, fogOfWar },
    layout: '1v1',
    seats: defaultSeats('1v1').map((seat) => {
      if (seat.slotId === 'alpha-1') {
        return {
          ...seat,
          occupant: { playerId: 'pid_host', displayName: 'Host' },
        };
      }
      if (seat.slotId === 'bravo-1') {
        return {
          ...seat,
          occupant: { playerId: 'pid_opp', displayName: 'Opp' },
        };
      }
      return seat;
    }),
  });
  const host = ServerMatchHost.create(matchId, store, {
    mapRadius: 25,
    turnLimit: 5,
    random: new SeededRandom(1),
    grid: createMinimalGrid(25),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: units,
  });
  await Promise.resolve();
  await Promise.resolve();
  return { host, store, matchId };
}

describe('ServerMatchHost fog-of-war integration', () => {
  it('filters live Event envelopes per attached player when fog is enabled', async () => {
    const { host } = await makeHost(true);
    const hostSock = makeSocket();
    const oppSock = makeSocket();
    host.attachSocket(hostSock, 'pid_host');
    host.attachSocket(oppSock, 'pid_opp');

    const event = movementLockedEvent('opp-21', host.highestSeq() + 1);
    const broadcastEvent = (
      host as unknown as {
        broadcastEvent(message: IEventMessage): Promise<void>;
      }
    ).broadcastEvent.bind(host);
    await broadcastEvent({
      kind: 'Event',
      matchId: 'match-fog-host',
      ts: '2026-04-30T00:00:00.000Z',
      event,
    });

    expect(hostSock.sent.some((s) => s.parsed.kind === 'Event')).toBe(false);
    const eventForOpponent = oppSock.sent.find(
      (s) => s.parsed.kind === 'Event',
    )?.parsed;
    expect(eventForOpponent).toBeDefined();
    if (eventForOpponent?.kind === 'Event') {
      expect((eventForOpponent.event as IGameEvent).payload).toMatchObject({
        unitId: 'opp-21',
      });
    }
  });

  it('streams fog-filtered replay slices to reconnecting players', async () => {
    const { host, store, matchId } = await makeHost(true);
    const hiddenEvent = movementLockedEvent('opp-21', host.highestSeq() + 1);
    await store.appendEvent(matchId, hiddenEvent);
    recordOnHost(host, hiddenEvent);

    const hostSock = makeSocket();
    const oppSock = makeSocket();
    await host.sendReplay(hostSock, hiddenEvent.sequence, 'pid_host');
    await host.sendReplay(oppSock, hiddenEvent.sequence, 'pid_opp');

    const hostChunks = hostSock.sent.filter(
      (s) => s.parsed.kind === 'ReplayChunk',
    );
    const oppChunks = oppSock.sent.filter(
      (s) => s.parsed.kind === 'ReplayChunk',
    );
    expect(hostChunks).toHaveLength(1);
    expect(oppChunks).toHaveLength(1);
    if (
      hostChunks[0].parsed.kind === 'ReplayChunk' &&
      oppChunks[0].parsed.kind === 'ReplayChunk'
    ) {
      expect(hostChunks[0].parsed.events).toEqual([]);
      expect(oppChunks[0].parsed.events).toHaveLength(1);
    }
  });

  it('filters replay movement while a unit leaves LOS and resumes when it re-enters', async () => {
    const { host, store, matchId } = await makeHost(true, [
      makeUnit('player-scout', GameSide.Player),
      makeUnit('opp-0', GameSide.Opponent),
    ]);
    let sequence = await nextSequence(store, matchId);
    const movedOut = movementDeclaredEvent('player-scout', sequence++, {
      q: 20,
      r: 5,
    });
    const hiddenLock = movementLockedEvent('player-scout', sequence++);
    const movedBack = movementDeclaredEvent('player-scout', sequence++, {
      q: -2,
      r: 5,
    });
    const visibleLock = movementLockedEvent('player-scout', sequence++);
    for (const event of [movedOut, hiddenLock, movedBack, visibleLock]) {
      await store.appendEvent(matchId, event);
      recordOnHost(host, event);
    }

    const oppSock = makeSocket();
    await host.sendReplay(oppSock, movedOut.sequence, 'pid_opp');

    const chunks = oppSock.sent.filter((s) => s.parsed.kind === 'ReplayChunk');
    const replayed =
      chunks[0].parsed.kind === 'ReplayChunk' ? chunks[0].parsed.events : [];
    expect(replayed.map((event) => (event as IGameEvent).id)).toEqual([
      visibleLock.id,
    ]);
  });

  it('redacts ambush attack details for the target while preserving attacker detail', async () => {
    const playerUnits = Array.from({ length: 22 }, (_, i) =>
      makeUnit(`player-${i}`, GameSide.Player),
    );
    const { host } = await makeHost(true, [
      ...playerUnits,
      makeUnit('opp-0', GameSide.Opponent),
    ]);
    const hostSock = makeSocket();
    const oppSock = makeSocket();
    host.attachSocket(hostSock, 'pid_host');
    host.attachSocket(oppSock, 'pid_opp');

    const event = attackResolvedEvent(
      'player-21',
      'opp-0',
      host.highestSeq() + 1,
    );
    const broadcastEvent = (
      host as unknown as {
        broadcastEvent(message: IEventMessage): Promise<void>;
      }
    ).broadcastEvent.bind(host);
    await broadcastEvent({
      kind: 'Event',
      matchId: 'match-fog-host',
      ts: '2026-04-30T00:00:00.000Z',
      event,
    });

    const hostEvent = hostSock.sent.find(
      (s) => s.parsed.kind === 'Event',
    )?.parsed;
    const oppEvent = oppSock.sent.find(
      (s) => s.parsed.kind === 'Event',
    )?.parsed;
    expect(hostEvent).toBeDefined();
    expect(oppEvent).toBeDefined();
    if (hostEvent?.kind === 'Event' && oppEvent?.kind === 'Event') {
      expect((hostEvent.event as IGameEvent).payload).toMatchObject({
        attackerId: 'player-21',
        targetId: 'opp-0',
      });
      expect((oppEvent.event as IGameEvent).payload).toEqual({
        targetId: 'opp-0',
        roll: 8,
        hit: true,
        location: 'center_torso',
        damage: 5,
        rolls: [3, 5, 2, 6],
      });
    }
  });

  it('bypasses per-player filtering when fog is disabled', async () => {
    const { host } = await makeHost(false);
    const hostSock = makeSocket();
    const oppSock = makeSocket();
    host.attachSocket(hostSock, 'pid_host');
    host.attachSocket(oppSock, 'pid_opp');

    const event = movementLockedEvent('opp-21', host.highestSeq() + 1);
    const broadcastEvent = (
      host as unknown as {
        broadcastEvent(message: IEventMessage): Promise<void>;
      }
    ).broadcastEvent.bind(host);
    await broadcastEvent({
      kind: 'Event',
      matchId: 'match-fog-host',
      ts: '2026-04-30T00:00:00.000Z',
      event,
    });

    expect(hostSock.sent.some((s) => s.parsed.kind === 'Event')).toBe(true);
    expect(oppSock.sent.some((s) => s.parsed.kind === 'Event')).toBe(true);
  });
});

const HIDDEN_FIELDS = [
  'gyroType',
  'cockpitType',
  'heatSinks',
  'heatSinkType',
  'hasMASC',
  'hasSupercharger',
] as const;

const hiddenRealFetch = global.fetch;

beforeAll(() => {
  global.fetch = (async (input: string | URL | Request) => {
    const url = new URL(String(input), 'http://localhost');
    const body = readFileSync(
      path.join(process.cwd(), 'public', decodeURIComponent(url.pathname)),
      'utf8',
    );
    return { ok: true, status: 200, json: async () => JSON.parse(body) };
  }) as unknown as typeof fetch;
});

afterAll(() => {
  global.fetch = hiddenRealFetch;
  resetCanonicalUnitService();
  resetNodeCanonicalUnitService();
});

async function catalogHostedBattle() {
  const matchId = 'fog-hidden-construction';
  const now = '2026-12-23T00:00:00.000Z';
  const meta: IMatchMeta = {
    matchId,
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host', 'pid_opp'],
    sideAssignments: [
      { playerId: 'pid_host', side: 'player' },
      { playerId: 'pid_opp', side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 8, turnLimit: 5, fogOfWar: true },
    unitBootstrap: [
      // Compact gyro, small cockpit, 12 double heat sinks.
      { unitId: 'p-prowler', unitRef: 'prowler-pwr-1x', side: 'player' },
      // MASC and a supercharger.
      { unitId: 'o-exter', unitRef: 'exterminator-ext-4dx', side: 'opponent' },
    ],
  };
  const store = new InMemoryMatchStore({ quiet: true });
  await store.createMatch(meta);
  const host = ServerMatchHost.create(
    matchId,
    store,
    await buildMatchHostBootstrapFromMeta(meta, { diceSeed: 1 }),
  );
  await Promise.resolve();
  await Promise.resolve();
  return { host, store, matchId };
}

/** A bare fold of the log, naming the owners as the server's state does. */
function ownedState(matchId: string, events: readonly IGameEvent[]) {
  return {
    ...deriveState(matchId, events),
    sideOwners: {
      [GameSide.Player]: 'pid_host',
      [GameSide.Opponent]: 'pid_opp',
    },
  };
}

/** The raw frames a player is sent on replaying from the start. */
async function received(
  host: ServerMatchHost,
  playerId: string,
): Promise<{ bytes: string; created: readonly IGameUnit[] }> {
  const frames: string[] = [];
  const socket: IMatchSocket = {
    send: (data: string) => void frames.push(data),
    close: () => undefined,
    readyState: 1,
  };
  await host.sendReplay(socket, 0, playerId);
  const events = frames.flatMap((frame) => {
    const message = JSON.parse(frame) as IServerMessage;
    return message.kind === 'ReplayChunk'
      ? (message.events as readonly IGameEvent[])
      : [];
  });
  const created = events.find((e) => e.type === GameEventType.GameCreated);
  return {
    bytes: frames.join(''),
    created: (created?.payload as IGameCreatedPayload).units,
  };
}

const unit = (units: readonly IGameUnit[], id: string) =>
  units.find((candidate) => candidate.id === id) as IGameUnit;

describe('ServerMatchHost fog-of-war: hidden construction between catalog units', () => {
  it.each([
    ['pid_opp', 'p-prowler', 'o-exter'],
    ['pid_host', 'o-exter', 'p-prowler'],
  ])(
    '%s is not sent the other unit gyro, cockpit, boosters or heat sinks',
    async (viewer, hidden, own) => {
      const { host } = await catalogHostedBattle();
      const { created } = await received(host, viewer);
      const theirs = JSON.stringify(unit(created, hidden));
      for (const field of HIDDEN_FIELDS) {
        expect(theirs).not.toContain(`"${field}"`);
      }
      // The unit is still on the map for this viewer.
      expect(unit(created, hidden)).toMatchObject({
        unitRef: expect.any(String),
        tonnage: expect.any(Number),
        armorByLocation: expect.any(Object),
      });
      expect(unit(created, own)).toHaveProperty('heatSinks');
    },
  );

  it('sends each owner its own unit complete', async () => {
    const { host } = await catalogHostedBattle();
    const prowler = unit(
      (await received(host, 'pid_host')).created,
      'p-prowler',
    );
    expect(prowler).toMatchObject({
      gyroType: expect.stringMatching(/compact/i),
      cockpitType: expect.stringMatching(/small/i),
      heatSinks: 12,
      heatSinkType: 'double',
    });
    const exterminator = unit(
      (await received(host, 'pid_opp')).created,
      'o-exter',
    );
    expect(exterminator).toMatchObject({
      hasMASC: true,
      hasSupercharger: true,
      heatSinks: 10,
    });
  });

  it('folds the redacted opening without the hidden values', async () => {
    const { host, store, matchId } = await catalogHostedBattle();
    const events = await store.getEvents(matchId, 0);
    const state = ownedState(matchId, events);
    const redacted = filterEventForPlayer(events[0], 'pid_opp', state, {
      fogOfWar: true,
    }) as IGameEvent;
    const prowler = deriveState(matchId, [redacted]).units['p-prowler'];
    expect(prowler.armor).toEqual(state.units['p-prowler'].armor);
    expect(prowler.hasMASC).toBe(false);
  });

  /** A critical hit as the server records it: the actor is the shooter. */
  function gyroCrit(matchId: string, sequence: number): IGameEvent[] {
    const at = { gameId: matchId, turn: 1, phase: GamePhase.WeaponAttack };
    const hit = { unitId: 'p-prowler', location: 'center_torso' };
    return [
      createCriticalHitEvent({
        ...at,
        ...hit,
        sequence,
        sourceUnitId: 'o-exter',
        component: 'gyro',
        count: 1,
      }),
      createCriticalHitResolvedEvent(
        matchId,
        sequence + 1,
        1,
        GamePhase.WeaponAttack,
        hit.unitId,
        hit.location,
        3,
        'gyro',
        'Compact Gyro',
        'Gyro hit',
        false,
      ),
    ];
  }

  it.each([
    // Who sees whom, then what each player receives of the two events.
    ['both sides see', () => true, 2, 2],
    ['the shooter is hidden from the target', () => false, 2, 0],
  ])(
    'judges a critical hit by the unit that took it when %s',
    async (_label, canSeeUnit, ownerCount, shooterCount) => {
      const { store, matchId } = await catalogHostedBattle();
      const events = await store.getEvents(matchId, 0);
      const state = ownedState(matchId, events);
      const crit = gyroCrit(matchId, events.length);
      const seenBy = (viewer: string) =>
        crit.flatMap(
          (event) =>
            filterEventForPlayer(event, viewer, state, {
              fogOfWar: true,
              canSeeUnit,
            }) ?? [],
        );
      expect(seenBy('pid_host')).toHaveLength(ownerCount);
      expect(seenBy('pid_opp')).toHaveLength(shooterCount);
      if (shooterCount === 0) {
        expect(JSON.stringify(seenBy('pid_host'))).not.toContain('o-exter');
      }
    },
  );

  it('keeps earlier-battle critical hits and ammo counts with the owner', async () => {
    const { store, matchId } = await catalogHostedBattle();
    const [created] = await store.getEvents(matchId, 0);
    const payload = created.payload as IGameCreatedPayload;
    const condition = {
      pilotWounds: 1,
      heat: 0,
      armor: { center_torso: 3 },
      structure: { center_torso: 5 },
      ammo: { 'secret-bin': 4 },
      criticalHits: [
        {
          location: 'center_torso',
          slotIndex: 3,
          componentType: 'gyro',
          componentName: 'Compact Gyro',
          effect: 'Gyro hit',
          destroyed: false,
        },
      ],
    };
    const carried: IGameEvent = {
      ...created,
      payload: {
        ...payload,
        units: payload.units.map((entry) =>
          entry.side === GameSide.Player
            ? { ...entry, campaignCondition: condition }
            : entry,
        ),
      },
    };
    const state = ownedState(matchId, [created]);
    const projected = (viewer: string) =>
      unit(
        (
          filterEventForPlayer(carried, viewer, state, { fogOfWar: true })
            ?.payload as IGameCreatedPayload
        ).units,
        'p-prowler',
      ).campaignCondition;
    expect(projected('pid_host')).toEqual(condition);
    expect(projected('pid_opp')).toEqual({
      pilotWounds: 1,
      heat: 0,
      armor: condition.armor,
      structure: condition.structure,
      ammo: {},
    });
  });
});
