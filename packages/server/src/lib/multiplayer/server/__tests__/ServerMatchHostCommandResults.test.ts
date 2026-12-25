import type { ICommandCommitResult } from '@/types/command-screen';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { buildPlayerSafeCommandResultEvent } from '@/lib/command-screen';
import { InMemoryMatchStore } from '@/lib/multiplayer/server/InMemoryMatchStore';
import {
  ServerMatchHost,
  type IMatchSocket,
} from '@/lib/multiplayer/server/ServerMatchHost';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { nowIso } from '@/types/multiplayer/Protocol';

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

async function makeHost(): Promise<{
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
    config: { mapRadius: 4, turnLimit: 5, fogOfWar: false },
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

describe('command-result events and the bounded replay', () => {
  it('includes a newly persisted event in a previously bounded replay', async () => {
    const { host, store, matchId } = await makeHost();
    const replay = makeSocket();
    host.boundReplayToEffectiveHead(host.highestSeq());
    const firstNew = host.highestSeq() + 1;
    await host.handleIntent({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'host-player',
      intent: { kind: 'Concede', side: GameSide.Player },
    });
    const added = await store.getEvents(matchId, firstNew);
    expect(added.map((entry) => entry.type)).toContain(GameEventType.GameEnded);
    await host.sendReplay(replay, firstNew, 'guest-player');
    const events = replay.sent.flatMap(({ parsed }) =>
      parsed.kind === 'ReplayChunk' ? parsed.events : [],
    );
    expect(events).toEqual(
      added.map((entry) => expect.objectContaining({ id: entry.id })),
    );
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
