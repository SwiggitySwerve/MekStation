import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { AcceptedIntentTracker } from '@/lib/multiplayer/server/reconnection/AcceptedIntentTracker';
import * as engine from '@/lib/multiplayer/server/ServerMatchHostEngineDispatch';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { nowIso, type IIntent } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

import { viewerHeadFromFrames } from '../../../../../../../e2e/helpers/gmTwoPlayerViewerHead';
import { appendUnreadable, refusalHost } from './hostRefusal.test-helpers';
import { RecordingSocket } from './recordingSocket.test-helpers';

jest.mock('@/lib/multiplayer/server/ServerMatchHostEngineDispatch', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/multiplayer/server/ServerMatchHostEngineDispatch')
  >('@/lib/multiplayer/server/ServerMatchHostEngineDispatch');
  return { ...actual, dispatchToEngine: jest.fn(actual.dispatchToEngine) };
});

afterEach(() => {
  jest.restoreAllMocks();
  _setCombatJournalAuthorityModeForTests(null);
});

describe('unreadable accepted engine command is refused by the host', () => {
  it.each([false, true])(
    'preserves store, both mirrors, live state and accepted IDs (journal=%s)',
    async (journalAuthority) => {
      _setCombatJournalAuthorityModeForTests('off');
      const matchId = `unreadable-intent-${journalAuthority}`;
      const { host, store } = await refusalHost(matchId, journalAuthority);
      expect(host.isJournalAuthorityEnabled()).toBe(journalAuthority);
      const sender = new RecordingSocket();
      const peer = new RecordingSocket();
      try {
        expect(await host.admitSocket(sender, 'p1', 'sender')).not.toBeNull();
        expect(await host.admitSocket(peer, 'p2', 'peer')).not.toBeNull();
        await host.handleSessionJoin(
          sender,
          'p1',
          undefined,
          matchId,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        );
        const expectedHead = viewerHeadFromFrames(sender.frames);
        expect(Boolean(expectedHead)).toBe(journalAuthority);
        sender.frames.length = 0;
        peer.frames.length = 0;
        const storedBefore = await store.getEvents(matchId);
        const metaBefore = await store.getMatchMeta(matchId);
        const liveBefore = host.getSessionForTests();
        const beforeMirrors = [
          buildMirrorSessionGated(storedBefore),
          buildMirrorSessionGated(storedBefore),
        ];
        expect(beforeMirrors.map((mirror) => mirror.kind)).toEqual([
          'session',
          'session',
        ]);
        const append = jest.spyOn(store, 'appendEvent');
        const appendBatch = jest.spyOn(store, 'appendCommandBatch');
        const record = jest.spyOn(AcceptedIntentTracker.prototype, 'record');
        const diagnostic = jest
          .spyOn(logger, 'warn')
          .mockImplementation(() => {});
        const { dispatchToEngine: dispatch } = jest.requireActual<
          typeof engine
        >('@/lib/multiplayer/server/ServerMatchHostEngineDispatch');
        const injected = jest
          .spyOn(engine, 'dispatchToEngine')
          .mockImplementationOnce((session, command) => {
            // Inject a writer defect after an otherwise accepted real command;
            // no store/reader seam is bypassed by this producer fault.
            dispatch(session, command);
            appendUnreadable(session, 'unreadable-output');
          });
        jest.replaceProperty(process, 'env', {
          ...process.env,
          NODE_ENV: 'production',
        });
        const envelope: IIntent = {
          kind: 'Intent',
          matchId,
          playerId: 'p1',
          ts: nowIso(),
          intentId: 'refused-command',
          expectedHead,
          intent: { kind: 'AdvancePhase' },
        };
        const messages = await host.handleIntent(envelope, 'sender', 'p1');
        expect(messages).toEqual([
          expect.objectContaining({
            kind: 'Error',
            code: 'INTERNAL_ERROR',
            intentId: envelope.intentId,
            reason: 'Unable to process the command.',
          }),
        ]);
        expect(sender.frames).toEqual(messages);
        expect(peer.frames).toEqual([]);
        expect(sender.readyState).toBe(1);
        expect(peer.readyState).toBe(1);
        expect(append).not.toHaveBeenCalled();
        expect(appendBatch).not.toHaveBeenCalled();
        expect(record).not.toHaveBeenCalled();
        expect(await store.getEvents(matchId)).toEqual(storedBefore);
        expect(await store.getMatchMeta(matchId)).toEqual(metaBefore);
        expect(host.getSessionForTests()).toBe(liveBefore);
        expect(diagnostic).toHaveBeenCalledWith(
          '[multiplayer] intent refused',
          expect.objectContaining({
            matchId,
            code: 'INTERNAL_ERROR',
            diagnostic: expect.stringContaining('unreadable-output'),
          }),
        );
        injected.mockImplementation(dispatch);
        // Same-ID retry succeeds: neither accepted-ID state nor the cursor was
        // advanced by the refused output, and the match remains playable.
        const retry = await host.handleIntent(envelope, 'sender', 'p1');
        expect(retry.some((message) => message.kind === 'Event')).toBe(true);
        expect(retry.some((message) => message.kind === 'Error')).toBe(false);
        expect(record).toHaveBeenCalledWith('refused-command');
        const afterRetry = await store.getEvents(matchId);
        expect(afterRetry.slice(0, storedBefore.length)).toEqual(storedBefore);
        expect(afterRetry[storedBefore.length].sequence).toBe(
          storedBefore.length,
        );
        expect(
          afterRetry.some((event) => event.id === 'unreadable-output'),
        ).toBe(false);
      } finally {
        await host.closeMatch();
      }
    },
  );
});
