import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IFogFramePayload, IFogView } from '@/types/gameplay/FogView';
import type {
  IEventMessage,
  IIntent,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { applyViewChanges } from '@/lib/battle-session/fogView/viewPatch';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { resetNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  GamePhase,
  GameSide,
  Facing,
  MovementType,
  type IGameEvent,
  type IGameUnit,
  type IUnitGameState,
} from '@/types/gameplay';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { createGmCorrectionAppliedEvent } from '@/utils/gameplay/gameEvents/gmCorrection';
import {
  createCriticalHitEvent,
  createCriticalHitResolvedEvent,
} from '@/utils/gameplay/gameEvents/statusCritical';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { rebuildSessionFromEvents } from '../MatchRecovery';
import { buildMatchHostBootstrapFromMeta } from '../matchUnitBootstrap';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';
import { recordOnHost } from './viewerHead.test-helpers';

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

/** An event of no unit; a change of phase also grows what is in sight. */
function phaseChangedEvent(sequence: number): IGameEvent {
  return {
    id: `evt-phase-${sequence}`,
    gameId: 'match-fog-host',
    sequence,
    timestamp: '2026-04-30T00:00:00.000Z',
    type: GameEventType.PhaseChanged,
    turn: 1,
    phase: GamePhase.Movement,
    payload: {
      fromPhase: GamePhase.Movement,
      toPhase: GamePhase.WeaponAttack,
    },
  } as IGameEvent;
}

/** The frames a player is sent on replaying from the start. */
async function replayed(
  host: ServerMatchHost,
  playerId: string,
): Promise<{
  readonly bytes: string;
  readonly view: IFogView;
  readonly events: readonly IGameEvent[];
}> {
  const sent: string[] = [];
  const socket: IMatchSocket = {
    send: (data: string) => void sent.push(data),
    close: () => undefined,
    readyState: 1,
  };
  await host.sendReplay(socket, 0, playerId);
  const frames = sent.flatMap((text) => {
    const message = JSON.parse(text) as IServerMessage;
    return message.kind === 'ReplayChunk'
      ? (message.events as readonly IGameEvent[]).map(
          (event) => event.payload as unknown as IFogFramePayload,
        )
      : [];
  });
  return {
    bytes: sent.join(''),
    view: frames.reduce<unknown>(
      (view, frame) => applyViewChanges(view, frame.changes),
      {},
    ) as IFogView,
    events: frames.flatMap((frame) => frame.events as readonly IGameEvent[]),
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
  it('tells a unit hit from out of sight its own damage and nothing of the shooter', async () => {
    const { host, store, matchId } = await makeHost(true, [
      makeUnit('player-gun', GameSide.Player),
      makeUnit('opp-0', GameSide.Opponent),
    ]);
    let sequence = await nextSequence(store, matchId);
    // The shooter leaves sensor range, and its move is revealed.
    for (const event of [
      movementDeclaredEvent('player-gun', sequence++, { q: 20, r: 5 }),
      movementLockedEvent('player-gun', sequence++),
      phaseChangedEvent(sequence++),
    ]) {
      await store.appendEvent(matchId, event);
      recordOnHost(host, event);
    }
    const shooterBefore = (await replayed(host, 'pid_host')).events.length;
    const targetBefore = (await replayed(host, 'pid_opp')).events.length;

    const at = { gameId: matchId, turn: 1, phase: GamePhase.WeaponAttack };
    const hit = { unitId: 'opp-0', location: 'center_torso' };
    for (const event of [
      attackResolvedEvent('player-gun', 'opp-0', sequence++),
      createCriticalHitEvent({
        ...at,
        ...hit,
        sequence: sequence++,
        sourceUnitId: 'player-gun',
        component: 'gyro',
        count: 1,
      }),
      createCriticalHitResolvedEvent(
        matchId,
        sequence++,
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
    ]) {
      await store.appendEvent(matchId, event);
      recordOnHost(host, event);
    }

    const target = (await replayed(host, 'pid_opp')).events.slice(targetBefore);
    expect(target.map((event) => event.type)).toEqual([
      GameEventType.AttackResolved,
      GameEventType.CriticalHit,
      GameEventType.CriticalHitResolved,
    ]);
    expect(target[0]!.payload).toEqual({
      targetId: 'opp-0',
      roll: 8,
      hit: true,
      location: 'center_torso',
      damage: 5,
      attackerArc: 'front',
    });
    expect(JSON.stringify(target)).not.toContain('player-gun');

    // The shooter keeps its own facts and is told nothing done to the target.
    const shooter = (await replayed(host, 'pid_host')).events.slice(
      shooterBefore,
    );
    expect(shooter.map((event) => event.type)).toEqual([
      GameEventType.AttackResolved,
    ]);
    expect(shooter[0]!.payload).toMatchObject({
      attackerId: 'player-gun',
      weaponId: 'medium-laser-1',
      heat: 3,
    });
    expect(shooter[0]!.payload).not.toHaveProperty('location');
    expect(shooter[0]!.payload).not.toHaveProperty('damage');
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

/**
 * What a unit brings from an earlier battle of a campaign: one point of
 * damage everywhere, a used-up shot in each bin and a hit on its gyro. The
 * opening is refused unless it matches the unit's own construction.
 */
function carried(entry: IGameUnit) {
  const less = (full: Readonly<Record<string, number>> = {}) =>
    Object.fromEntries(
      Object.entries(full).map(([place, points]) => [place, points - 1]),
    );
  return {
    pilotWounds: 1,
    heat: 0,
    armor: less(entry.armorByLocation),
    structure: less(entry.structureByLocation),
    ammo: Object.fromEntries(
      (entry.ammoConstruction ?? []).map(({ binId, maxRounds }) => [
        binId,
        maxRounds - 1,
      ]),
    ),
    criticalHits: [
      {
        location: 'center_torso',
        slotIndex: 3,
        componentType: 'gyro' as const,
        componentName: `gyro-of-${entry.id}`,
        effect: 'Gyro hit',
        destroyed: false,
      },
    ],
  };
}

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
    // On a map this small the sides start in sensor range of each other.
    config: { mapRadius: 5, turnLimit: 5, fogOfWar: true },
    unitBootstrap: [
      // Compact gyro, small cockpit, 12 double heat sinks.
      { unitId: 'p-prowler', unitRef: 'prowler-pwr-1x', side: 'player' },
      // MASC and a supercharger.
      { unitId: 'o-exter', unitRef: 'exterminator-ext-4dx', side: 'opponent' },
    ],
  };
  const store = new InMemoryMatchStore({ quiet: true });
  await store.createMatch(meta);
  const bootstrap = await buildMatchHostBootstrapFromMeta(meta, {
    diceSeed: 1,
  });
  const host = ServerMatchHost.create(matchId, store, {
    ...bootstrap,
    gameUnits: bootstrap.gameUnits.map((entry) => ({
      ...entry,
      campaignCondition: carried(entry),
    })),
  });
  await Promise.resolve();
  await Promise.resolve();
  /** One more change of phase with both units in sight. */
  const nextPhase = async () => {
    const event = {
      ...phaseChangedEvent(await nextSequence(store, matchId)),
      gameId: matchId,
    };
    await store.appendEvent(matchId, event);
    recordOnHost(host, event);
  };
  const catalog = (id: string) =>
    bootstrap.gameUnits.find((entry) => entry.id === id)!;
  return { host, nextPhase, catalog, store, meta };
}

/** The other side's unit as the device holds it, roster and battle state. */
const unitOf = (view: IFogView, id: string) => ({
  roster: view.roster[id]!,
  state: (view.state.units as Readonly<Record<string, IUnitGameState>>)[id]!,
});

describe('ServerMatchHost fog-of-war: hidden construction between catalog units', () => {
  it.each([
    ['pid_opp', 'p-prowler', 'o-exter'],
    ['pid_host', 'o-exter', 'p-prowler'],
  ])(
    '%s is not sent the other unit construction or earlier damage until it knows the unit exactly',
    async (viewer, hidden, own) => {
      const { host, nextPhase, catalog } = await catalogHostedBattle();
      const secrets = [
        ...HIDDEN_FIELDS.map((field) => `"${field}"`),
        '"ammo":{"',
        `gyro-of-${hidden}`,
        'campaignCondition',
      ];
      const check = async () => {
        const { view, bytes } = await replayed(host, viewer);
        const theirs = JSON.stringify(unitOf(view, hidden));
        for (const secret of secrets) expect(theirs).not.toContain(secret);
        expect(bytes).not.toContain(`gyro-of-${hidden}`);
        expect(unitOf(view, own).roster.campaignCondition).toEqual(
          carried(catalog(own)),
        );
        return unitOf(view, hidden);
      };
      // A contact: a mark on the map and no more.
      expect((await check()).roster.unitRef).toBe('');
      await nextPhase();
      // Identified: the design is known, the record sheet is not.
      expect((await check()).roster).toMatchObject({
        unitRef: catalog(hidden).unitRef,
        tonnage: expect.any(Number),
      });

      // The same words do arrive with the record sheet.
      await nextPhase();
      const exact = unitOf((await replayed(host, viewer)).view, hidden);
      expect(exact.roster.campaignCondition).toEqual(carried(catalog(hidden)));
    },
  );

  it('shows an identified unit condition in quarters of its armor', async () => {
    const { host, nextPhase, catalog } = await catalogHostedBattle();
    await nextPhase();
    const seen = unitOf((await replayed(host, 'pid_opp')).view, 'p-prowler');
    // One point of earlier damage still rounds up to the full quarter.
    expect(seen.state.armor.center_torso).toBe(
      catalog('p-prowler').armorByLocation!.center_torso,
    );
  });

  it('sends each owner its own unit complete', async () => {
    const { host } = await catalogHostedBattle();
    const prowler = unitOf(
      (await replayed(host, 'pid_host')).view,
      'p-prowler',
    );
    expect(prowler.roster).toMatchObject({
      gyroType: expect.stringMatching(/compact/i),
      cockpitType: expect.stringMatching(/small/i),
      heatSinks: 12,
      heatSinkType: 'double',
    });
    const exterminator = unitOf(
      (await replayed(host, 'pid_opp')).view,
      'o-exter',
    );
    expect(exterminator.roster).toMatchObject({
      hasMASC: true,
      hasSupercharger: true,
      heatSinks: 10,
    });
  });

  it('still opens a battle that recorded a correction before they were refused', async () => {
    const { host, store, meta } = await catalogHostedBattle();
    const { matchId } = meta;
    const event = createGmCorrectionAppliedEvent(host.getSessionForTests(), {
      family: 'heat',
      unitId: 'p-prowler',
      heat: 9,
    });
    await store.appendEvent(matchId, event);
    const reopened = await ServerMatchHost.recover(
      matchId,
      store,
      await rebuildSessionFromEvents(
        matchId,
        await store.getEvents(matchId, 0),
        meta,
      ),
    );
    const owner = await replayed(reopened, 'pid_host');
    expect(unitOf(owner.view, 'p-prowler').state.heat).toBe(9);
    const other = await replayed(reopened, 'pid_opp');
    expect(other.view.roster['p-prowler']).toBeDefined();
    expect(other.bytes).not.toContain('"heat":9');
  });

  const position = { q: 0, r: 0 };
  it.each<Extract<IIntent['intent'], { kind: 'GmCorrection' }>['correction']>([
    {
      family: 'attack',
      unitId: 'o-exter',
      attackerId: 'p-prowler',
      attackSequence: 0,
      hit: false,
      changes: [],
    },
    {
      family: 'equipment',
      unitId: 'o-exter',
      hitSequence: 0,
      location: 'left_arm',
      componentName: 'Laser',
      componentDamage: {},
      gear: {},
      slots: [],
    },
    { family: 'heat', unitId: 'o-exter', heat: 3 },
    { family: 'heat', unitId: 'nobody', heat: 3 },
    {
      family: 'damage',
      unitId: 'o-exter',
      location: 'left_arm',
      armor: 1,
      structure: 1,
    },
    {
      family: 'position-facing',
      unitId: 'o-exter',
      position,
      facing: 0,
      secondaryFacing: 0,
    },
    { family: 'rescue', unitId: 'o-exter' },
    {
      family: 'initiative',
      winner: GameSide.Player,
      firstMover: GameSide.Player,
    },
  ])('takes no correction, whoever asks: %j', async (correction) => {
    const { host } = await catalogHostedBattle();
    const before = host.getSessionForTests().events.length;
    const answer = async (playerId: string) => {
      const frames = await host.handleIntent(
        {
          kind: 'Intent',
          matchId: 'fog-hidden-construction',
          ts: '2026-12-25T00:00:00.000Z',
          playerId,
          intentId: `gm-${playerId}`,
          intent: { kind: 'GmCorrection', correction },
        },
        `conn-${playerId}`,
        playerId,
      );
      return frames.map((frame) => 'reason' in frame && frame.reason);
    };
    // The same words for every correction, also for a unit that is not there.
    expect(await answer('pid_host')).toEqual([
      'A battle with hidden information takes no corrections.',
    ]);
    expect(await answer('pid_opp')).toEqual([
      'Only the host can correct the battle.',
    ]);
    expect(host.getSessionForTests().events).toHaveLength(before);
  });
});
