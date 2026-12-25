import type { ICommandCommitResult } from '@/types/command-screen';
import type { IGameEvent } from '@/types/gameplay';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  extractPlayerSafeCommandResults,
  buildPlayerSafeCommandResultEvent,
} from '@/lib/command-screen';
import { InMemoryMatchStore } from '@/lib/multiplayer/server/InMemoryMatchStore';
import {
  ServerMatchHost,
  type IMatchSocket,
} from '@/lib/multiplayer/server/ServerMatchHost';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { nowIso, type IIntent } from '@/types/multiplayer/Protocol';
import {
  disableDiagnosticCapture,
  enableDiagnosticCapture,
  getCapturedDiagnostics,
} from '@/utils/logger';

interface IRecordedSend {
  readonly payload: string;
  readonly parsed: IServerMessage;
}

function makeSocket(): IMatchSocket & { readonly sent: IRecordedSend[] } {
  const sent: IRecordedSend[] = [];
  let closed = false;
  return {
    send(data: string) {
      sent.push({
        payload: data,
        parsed: JSON.parse(data) as IServerMessage,
      });
    },
    close() {
      closed = true;
    },
    get readyState() {
      return closed ? 3 : 1;
    },
    sent,
  } as IMatchSocket & { readonly sent: IRecordedSend[] };
}

async function makeHost(fogOfWar = false): Promise<{
  readonly host: ServerMatchHost;
  readonly store: InMemoryMatchStore;
  readonly matchId: string;
}> {
  const store = new InMemoryMatchStore({ quiet: true });
  const matchId = 'match-command-result';
  const now = '2026-06-30T12:00:00.000Z';
  await store.createMatch({
    matchId,
    hostPlayerId: 'host-player',
    playerIds: ['host-player', 'guest-player'],
    sideAssignments: [
      { playerId: 'host-player', side: 'player' },
      { playerId: 'guest-player', side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 5, fogOfWar },
  });

  const host = ServerMatchHost.create(matchId, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(42),
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: [],
  });

  await Promise.resolve();
  await Promise.resolve();
  return { host, store, matchId };
}

function makeGmCorrectionResult(): ICommandCommitResult<
  { readonly summary: string; readonly changedStateRefs: readonly string[] },
  { readonly hiddenRationale: string; readonly hiddenEncounterNote: string }
> {
  return {
    commandId: 'gm.tactical.correct-heat',
    previewId: 'preview-heat',
    domain: 'combat',
    status: 'committed',
    authority: 'host-gm',
    subjectRefs: [{ id: 'atlas-1', type: 'unit', label: 'Atlas' }],
    publicEffect: {
      summary: 'Atlas heat corrected to 8.',
      changedStateRefs: ['unit:atlas-1:heat'],
    },
    privateMetadata: {
      hiddenRationale: 'Hidden GM adjudication reason.',
      hiddenEncounterNote: 'Secret ambush state remains private.',
    },
    resultingState: {
      label: 'Heat corrected',
      entityRefs: [{ id: 'atlas-1', type: 'unit', label: 'Atlas' }],
      fields: { heat: 8 },
    },
    ledgerRef: 'ledger-gm-heat',
    diagnosticEvent: 'command_gm_intervention_committed',
    committedAt: '2026-06-30T12:00:00.000Z',
  };
}

function eventMessages(socket: { readonly sent: readonly IRecordedSend[] }) {
  return socket.sent
    .map((send) => send.parsed)
    .filter(
      (message): message is Extract<IServerMessage, { kind: 'Event' }> =>
        message.kind === 'Event',
    );
}

describe('ServerMatchHost command-result publication', () => {
  beforeEach(() => {
    enableDiagnosticCapture();
  });

  afterEach(() => {
    disableDiagnosticCapture(true);
  });

  it('persists, broadcasts, and replays host GM results as player-safe public events', async () => {
    const { host, store, matchId } = await makeHost();
    const hostSocket = makeSocket();
    const guestSocket = makeSocket();
    host.attachSocket(hostSocket, 'host-player');
    host.attachSocket(guestSocket, 'guest-player');

    const message = await host.publishHostCommandResult({
      actorId: 'host-player',
      source: 'host-gm-intervention',
      result: makeGmCorrectionResult(),
      timestamp: '2026-06-30T12:00:01.000Z',
    });
    const event = message.event as IGameEvent;

    expect(event.type).toBe(GameEventType.CommandResultPublished);
    expect(event.visibility).toBe('public');
    expect(host.highestSeq()).toBe(event.sequence);
    expect(host.getSessionForTests().events.at(-1)?.id).toBe(event.id);

    const persisted = await store.getEvents(matchId, event.sequence);
    expect(persisted.map((entry) => entry.id)).toContain(event.id);
    expect(extractPlayerSafeCommandResults(persisted)).toHaveLength(1);

    const hostEvents = eventMessages(hostSocket);
    const guestEvents = eventMessages(guestSocket);
    expect(hostEvents).toHaveLength(1);
    expect(guestEvents).toHaveLength(1);
    expect(JSON.stringify(hostEvents)).not.toContain('Hidden GM');
    expect(JSON.stringify(guestEvents)).not.toContain('Secret ambush');
    expect(JSON.stringify(guestEvents)).not.toContain('privateMetadata');

    const replaySocket = makeSocket();
    await host.sendReplay(replaySocket, event.sequence, 'guest-player');
    const replayed = replaySocket.sent
      .map((send) => send.parsed)
      .flatMap((parsed) => (parsed.kind === 'ReplayChunk' ? parsed.events : []))
      .filter(
        (entry): entry is IGameEvent =>
          (entry as IGameEvent).type === GameEventType.CommandResultPublished,
      );
    expect(replayed.map((entry) => entry.id)).toEqual([event.id]);
    expect(JSON.stringify(replayed)).not.toContain('Hidden GM');
    expect(getCapturedDiagnostics()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          service: 'command-screen',
          event: 'command_gm_intervention_committed',
          metadata: expect.objectContaining({
            domain: 'combat',
            commandId: 'gm.tactical.correct-heat',
            persistenceRef: event.id,
            userVisibleStateChanged: true,
          }),
        }),
        expect.objectContaining({
          service: 'command-screen',
          event: 'command_reload_validated',
          metadata: expect.objectContaining({
            domain: 'combat',
            commandId: 'gm.tactical.correct-heat',
            persistenceRef: event.id,
            resultCount: 1,
          }),
        }),
      ]),
    );
    expect(JSON.stringify(getCapturedDiagnostics())).not.toContain('Hidden GM');
    expect(JSON.stringify(getCapturedDiagnostics())).not.toContain(
      'Secret ambush',
    );
    expect(JSON.stringify(getCapturedDiagnostics())).not.toContain(
      'privateMetadata',
    );
  });

  // A result can name any unit, so a side in a match with hidden
  // information is not told it, neither live nor on a replay.
  it('records a fog match result and tells neither side of it', async () => {
    const { host, store, matchId } = await makeHost(true);
    const hostSocket = makeSocket();
    const guestSocket = makeSocket();
    host.attachSocket(hostSocket, 'host-player');
    host.attachSocket(guestSocket, 'guest-player');

    const message = await host.publishHostCommandResult({
      actorId: 'host-player',
      source: 'host-gm-intervention',
      result: makeGmCorrectionResult(),
      timestamp: '2026-06-30T12:00:01.000Z',
    });
    const event = message.event as IGameEvent;
    const hostReplay = makeSocket();
    await host.sendReplay(hostReplay, 0, 'host-player');
    const guestReplay = makeSocket();
    await host.sendReplay(guestReplay, 0, 'guest-player');

    const stored = await store.getEvents(matchId, event.sequence);
    expect(JSON.stringify(stored)).toContain('Atlas heat corrected to 8.');
    // Both sides are served, and nothing they got speaks of the result.
    for (const socket of [hostReplay, guestReplay]) {
      expect(JSON.stringify(socket.sent)).toContain('fog_view_updated');
    }
    for (const socket of [hostSocket, hostReplay, guestSocket, guestReplay]) {
      const wire = JSON.stringify(socket.sent);
      expect(wire).not.toContain('Atlas heat');
      expect(wire).not.toContain(event.id);
      expect(wire).not.toMatch(/Hidden GM|Secret ambush|privateMetadata/);
    }
  });

  it('includes a newly persisted GM command result in a previously bounded replay', async () => {
    const { host } = await makeHost();
    const replay = makeSocket();
    host.boundReplayToEffectiveHead(host.highestSeq());
    const message = await host.publishHostCommandResult({
      actorId: 'host-player',
      source: 'host-gm-intervention',
      result: makeGmCorrectionResult(),
      timestamp: '2026-06-30T12:00:01.000Z',
    });
    const event = message.event as IGameEvent;
    await host.sendReplay(replay, event.sequence, 'guest-player');
    const events = replay.sent.flatMap(({ parsed }) =>
      parsed.kind === 'ReplayChunk' ? parsed.events : [],
    );
    expect(events).toEqual([expect.objectContaining({ id: event.id })]);
  });

  it('advances the host cursor so later engine intents do not re-broadcast the GM result', async () => {
    const { host, store, matchId } = await makeHost();
    const socket = makeSocket();
    host.attachSocket(socket, 'host-player');

    const commandMessage = await host.publishHostCommandResult({
      actorId: 'host-player',
      source: 'host-gm-intervention',
      result: makeGmCorrectionResult(),
      timestamp: '2026-06-30T12:00:01.000Z',
    });
    const commandEvent = commandMessage.event as IGameEvent;

    const intent: IIntent = {
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'host-player',
      intent: { kind: 'Concede', side: GameSide.Player },
    };
    await host.handleIntent(intent);

    const sentCommandEvents = eventMessages(socket).filter(
      (message) =>
        (message.event as IGameEvent).type ===
        GameEventType.CommandResultPublished,
    );
    expect(sentCommandEvents).toHaveLength(1);

    const persisted = await store.getEvents(matchId, 0);
    expect(
      persisted.filter(
        (event) => event.type === GameEventType.CommandResultPublished,
      ),
    ).toHaveLength(1);
    const gameEnded = persisted.find(
      (event) => event.type === GameEventType.GameEnded,
    );
    expect(gameEnded?.sequence).toBeGreaterThan(commandEvent.sequence);
  });

  it('builds command-result events with public fog visibility by default', () => {
    const event = buildPlayerSafeCommandResultEvent({
      gameId: 'game-1',
      sequence: 3,
      turn: 1,
      phase: GamePhase.Movement,
      actorId: 'host-player',
      source: 'host-gm-intervention',
      result: makeGmCorrectionResult(),
      timestamp: '2026-06-30T12:00:01.000Z',
    });

    expect(event.visibility).toBe('public');
  });
});
