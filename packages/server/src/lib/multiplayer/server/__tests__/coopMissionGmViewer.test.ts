/**
 * The game master of a co-op campaign sees the whole mission battle, though
 * it is fought on a mission match of its own: the GM's participant row is
 * keyed by the campaign and its co-op session, not by the mission match.
 */
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import {
  GameEventType,
  GamePhase,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  CAMPAIGN_SESSION,
  CREW_MATCH,
  CrewBattle,
  crewSocket,
  refusals,
  type CrewSocket,
  type ICrewOptions,
} from './coopUnitControl.test-helpers';

// The browser match log does not exist on the server.
jest.mock('@/lib/p2p/matchLogStorage', () => {
  const actual = jest.requireActual<typeof import('@/lib/p2p/matchLogStorage')>(
    '@/lib/p2p/matchLogStorage',
  );
  return {
    ...actual,
    matchLogStorage: {
      ...actual.matchLogStorage,
      appendEvent: jest.fn(async () => undefined),
    },
  };
});

const AT = '2026-12-23T00:00:00.000Z';
let battle: CrewBattle;

afterEach(async () => {
  await battle.dispose();
});

function seat(participantId: string, role: 'gm' | 'player'): void {
  const bound = battle.store.bindCampaignSessionParticipant({
    campaignId: 'campaign',
    sessionId: CAMPAIGN_SESSION,
    participantId,
    seat: role,
    boundAt: AT,
  });
  expect(bound.kind).toBe('bound');
}

/** `gm` names who runs the campaign; `guest` is an ordinary player. */
async function open(gm: string, options: ICrewOptions = {}): Promise<void> {
  battle = await CrewBattle.open({ sealedUntilPhaseClose: true, ...options });
  seat(gm, 'gm');
  seat('guest', 'player');
}

/** Every player unit declares; the server then declares the enemy's move. */
async function declareMovement(): Promise<void> {
  for (let step = 0; step < 3; step += 1) {
    if (battle.state.phase === GamePhase.Movement) break;
    expect(
      refusals(await battle.order('host', { kind: 'AdvancePhase' })),
    ).toEqual([]);
  }
  for (const [player, unitId] of [
    ['host', 'unit-host'],
    ['guest', 'unit-guest'],
    ['guest', 'unit-guest-2'],
    ['ally', 'unit-ally'],
  ] as const) {
    const unit = battle.state.units[unitId];
    expect(
      refusals(
        await battle.order(player, {
          kind: 'Move',
          unitId,
          to: unit.position,
          facing: unit.facing,
          movementType: 'stationary',
        }),
      ),
    ).toEqual([]);
  }
  await battle.idle();
}

async function enemyDeclarationId(): Promise<string> {
  const declared = (await battle.store.getEvents(CREW_MATCH)).find(
    (event) =>
      event.type === GameEventType.MovementDeclared &&
      (event.payload as { unitId?: string }).unitId === 'opponent',
  );
  expect(declared).toBeDefined();
  return declared!.id;
}

interface IWireEvent {
  readonly id: string;
  readonly sequence?: number;
}

/** Every event a socket received, live or replayed. */
function received(socket: CrewSocket): readonly IWireEvent[] {
  return socket.frames.flatMap((frame: IServerMessage) => {
    if (frame.kind === 'Event') return [frame.event as IWireEvent];
    if (frame.kind === 'ReplayChunk') return [...frame.events] as IWireEvent[];
    return [];
  });
}

const receivedIds = (playerId: string) =>
  received(battle.sockets.get(playerId)!).map((event) => event.id);

describe('a co-op GM in a mission', () => {
  it('receives the enemy sealed choice and authority positions; a teammate receives neither', async () => {
    await open('gm', { separateGm: true });
    await declareMovement();
    const enemy = await enemyDeclarationId();

    expect(receivedIds('gm')).toContain(enemy);
    expect(receivedIds('guest')).not.toContain(enemy);
    const last = (id: string) => received(battle.sockets.get(id)!).at(-1)!;
    expect(last('gm').sequence).toEqual(expect.any(Number));
    expect(last('guest').sequence).toBeUndefined();

    // The reveal sends the teammate the choice, and the GM nothing twice.
    expect(
      refusals(await battle.order('host', { kind: 'AdvancePhase' })),
    ).toEqual([]);
    expect(receivedIds('guest')).toContain(enemy);
    expect(receivedIds('gm').filter((id) => id === enemy)).toHaveLength(1);
  });

  it('gets the same on reconnect and replay', async () => {
    await open('gm', { separateGm: true });
    await declareMovement();
    const enemy = await enemyDeclarationId();
    await battle.drop('gm');
    expect(battle.host.isPausedForReconnect()).toBe(false);
    await battle.drop('guest');

    await battle.join('gm');
    await battle.join('guest');

    expect(receivedIds('gm')).toContain(enemy);
    expect(receivedIds('guest')).not.toContain(enemy);
    const replay = crewSocket();
    battle.host.attachSocket(replay, 'gm');
    await battle.host.sendReplay(replay, 0);
    expect(received(replay).map((event) => event.id)).toContain(enemy);
    // The browser builds the watched board from exactly these frames.
    expect(buildMirrorSession(received(replay))?.currentState.phase).toBe(
      GamePhase.Movement,
    );
  });

  it('cannot order any unit, concede or advance the phase while commanding none', async () => {
    await open('gm', { separateGm: true });
    // A GM who stayed in Command HQ is still listed on the players' side.
    const meta = await battle.store.getMatchMeta(CREW_MATCH);
    await battle.store.updateMatchMeta(CREW_MATCH, {
      sideAssignments: [
        ...(meta.sideAssignments ?? []),
        { playerId: 'gm', side: 'player' },
      ],
    });
    const before = await battle.store.getEvents(CREW_MATCH);

    for (const intent of [
      { kind: 'AdvancePhase' },
      { kind: 'Concede', side: 'player' },
      { kind: 'Pass', unitId: 'unit-host' },
      { kind: 'Pass', unitId: 'opponent' },
    ] as const) {
      expect(refusals(await battle.order('gm', intent))).toHaveLength(1);
    }

    expect(await battle.store.getEvents(CREW_MATCH)).toEqual(before);
  });

  it('who also deploys sees everything and commands only their own units', async () => {
    await open('host');
    for (let step = 0; step < 3; step += 1) {
      if (battle.state.phase === GamePhase.Movement) break;
      await battle.order('host', { kind: 'AdvancePhase' });
    }
    const before = await battle.store.getEvents(CREW_MATCH);
    for (const unitId of ['unit-guest', 'unit-ally', 'opponent']) {
      expect(
        refusals(await battle.order('host', { kind: 'Pass', unitId })),
      ).toHaveLength(1);
    }
    expect(await battle.store.getEvents(CREW_MATCH)).toEqual(before);

    await declareMovement();
    expect(receivedIds('host')).toContain(await enemyDeclarationId());
    expect(receivedIds('guest')).not.toContain(await enemyDeclarationId());
  });

  it.each(['gm', 'guest'])(
    'sends nothing to %s once removed from the campaign session',
    async (removed) => {
      await open('gm', { separateGm: true });
      // They have been sent frames as a member already.
      expect(
        refusals(await battle.order('host', { kind: 'AdvancePhase' })),
      ).toEqual([]);
      const socket = battle.sockets.get(removed)!;
      const seen = received(socket).length;
      expect(seen).toBeGreaterThan(0);

      battle.store.revokeCampaignSessionParticipant({
        campaignId: 'campaign',
        sessionId: CAMPAIGN_SESSION,
        participantId: removed,
        revokedAt: AT,
      });
      if (removed === 'guest') {
        // The other players go on without them.
        await battle.order('host', { kind: 'AdvancePhase' });
      } else {
        await declareMovement();
      }

      expect(received(socket)).toHaveLength(seen);
      expect(
        refusals(await battle.order(removed, { kind: 'AdvancePhase' }))[0],
      ).toContain('AUTH_REJECTED');
      expect(await battle.host.admitSocket(crewSocket(), removed)).toBeNull();
    },
  );
});

describe('a match that is no co-op mission', () => {
  it('gives a campaign GM no extra sight', async () => {
    await open('host', { versus: true });
    for (let step = 0; step < 3; step += 1) {
      if (battle.state.phase === GamePhase.Movement) break;
      await battle.order('host', { kind: 'AdvancePhase' });
    }
    const unit = battle.state.units['unit-guest'];
    expect(
      refusals(
        await battle.order('guest', {
          kind: 'Move',
          unitId: 'unit-guest',
          to: unit.position,
          facing: unit.facing,
          movementType: 'stationary',
        }),
      ),
    ).toEqual([]);
    const declared = (await battle.store.getEvents(CREW_MATCH)).find(
      (event) => event.type === GameEventType.MovementDeclared,
    )!;
    expect(receivedIds('guest')).toContain(declared.id);
    expect(receivedIds('host')).not.toContain(declared.id);
  });
});
