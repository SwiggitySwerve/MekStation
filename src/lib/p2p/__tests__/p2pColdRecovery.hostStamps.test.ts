/*
 * BACKLOG "OPEN + GATE: host-stamped event streams are refused by the replay-library NDJSON and match-log-idb formats"
 * If P2P starts stamping events, satisfy that gate before changing this contract.
 */
import '@/lib/p2p/localBattleHost';
import 'fake-indexeddb/auto';
import { hydrateRecoverableSessionWithReport } from '@/engine/InteractiveSession.persistence';
import { buildEndPhaseIntent } from '@/lib/p2p/intentTranslation';
import {
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay';

import {
  GUEST_PEER,
  openColdRecoveryPeers,
  startStampSession,
  wirePeers,
} from './p2pRecovery.test-helpers';

describe('P2P channel logs cold-recover after an accepted dice command', () => {
  it('preserves canonical events on both peers without adding hosted-server stamps', async () => {
    const pair = openColdRecoveryPeers('p2p');
    const { hostLog, guestLog } = pair;
    const matchId = 'p2p-stamp-recovery';
    const units: IGameUnit[] = [GameSide.Player, GameSide.Opponent].map(
      (side) => ({
        id: `${side}-0`,
        name: side,
        side,
        unitRef: 'atlas-as7-d',
        pilotRef: 'Regular',
        gunnery: 4,
        piloting: 5,
      }),
    );
    const { source, consumedDice } = startStampSession(matchId, units);
    const guestObserved: IGameEvent[] = [];
    const { hostChannel, guestChannel, outcomes, close } = wirePeers(
      pair,
      matchId,
      source,
      (event) => guestObserved.push(event),
    );
    try {
      for (const event of source.getSession().events)
        hostChannel.broadcastEvent(event);
      expect(source.getState().phase).toBe(GamePhase.Initiative);
      guestChannel.broadcastIntent(
        buildEndPhaseIntent(GUEST_PEER, { phase: GamePhase.Initiative }),
      );
      expect(outcomes).toMatchObject([
        { outcome: 'applied', command: { kind: 'advancePhase' } },
      ]);
      expect(consumedDice).toHaveLength(4);
      expect(source.getState().phase).toBe(GamePhase.Movement);
      expect(guestObserved).toEqual(source.getSession().events);
      await Promise.all([
        hostLog.flushPendingWrites(),
        guestLog.flushPendingWrites(),
      ]);
      for (const storage of [hostLog, guestLog]) {
        const stored = await storage.getEventsForMatch(matchId);
        expect(stored).toEqual(source.getSession().events);
        const stampedEvents = stored.filter((event) =>
          ['intentId', 'rolls'].some((key) =>
            Object.hasOwn(event.payload, key),
          ),
        );
        storage.close();
        const recovery = await hydrateRecoverableSessionWithReport(
          matchId,
          storage,
        );
        expect(stampedEvents).toEqual([]);
        expect(recovery.session.currentState).toEqual(source.getState());
      }
    } finally {
      await close();
    }
  });
});
