/*
 * BACKLOG "OPEN + GATE: host-stamped event streams are refused by the replay-library NDJSON and match-log-idb formats"
 * If P2P starts stamping events, satisfy that gate before changing this contract.
 */
import '@/lib/p2p/localBattleHost';
import 'fake-indexeddb/auto';
import { hydrateRecoverableSessionWithReport } from '@/engine/InteractiveSession.persistence';
import { buildEndPhaseIntent } from '@/lib/p2p/intentTranslation';
import {
  GameEventType,
  GamePhase,
  GameSide,
  PSRTrigger,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import {
  createCriticalHitResolvedEvent,
  createPSRTriggeredEvent,
} from '@/utils/gameplay/gameEvents';

import {
  GUEST_PEER,
  openColdRecoveryPeers,
  startStampSession,
  wirePeers,
} from './p2pRecovery.test-helpers';

describe('P2P channel logs cold-recover after a destroyed-gyro command', () => {
  it('cold-recovers both peers after the real PSR writer resolves the destroyed gyro', async () => {
    const pair = openColdRecoveryPeers('p2p-gyro');
    const { hostLog, guestLog } = pair;
    const matchId = 'p2p-gyro-recovery';
    const { armorByLocation, structureByLocation } = turnUnit('p');
    const units: IGameUnit[] = [GameSide.Player, GameSide.Opponent].map(
      (side) => ({
        id: `${side}-0`,
        name: side,
        side,
        unitRef: 'atlas-as7-d',
        pilotRef: 'Regular',
        gunnery: 4,
        piloting: 5,
        tonnage: 50,
        armorByLocation,
        structureByLocation,
      }),
    );
    const { source, consumedDice } = startStampSession(matchId, units);
    const guestObserved: IGameEvent[] = [];
    const { hostChannel, guestChannel, broadcastNew, outcomes, close } =
      wirePeers(pair, matchId, source, (event) => guestObserved.push(event));
    try {
      for (const event of source.getSession().events)
        hostChannel.broadcastEvent(event);
      // Phase transitions use the same accepted guest-intent/router/channel path.
      for (
        let steps = 0;
        source.getState().phase !== GamePhase.End && steps < 8;
        steps++
      ) {
        guestChannel.broadcastIntent(
          buildEndPhaseIntent(GUEST_PEER, { phase: source.getState().phase }),
        );
        expect(outcomes[outcomes.length - 1]).toMatchObject({
          outcome: 'applied',
          command: { kind: 'advancePhase' },
        });
      }
      expect(source.getState().phase).toBe(GamePhase.End);
      // Recreate the gyro trigger with real critical-hit and PSR factories.
      // No fabricated PSRResolved payload or cached-state mutation is used.
      for (const slotIndex of [3, 4]) {
        const before = source.getSession();
        broadcastNew(() =>
          source.appendEvent(
            createCriticalHitResolvedEvent({
              gameId: before.id,
              sequence: before.events.length,
              turn: before.currentState.turn,
              phase: GamePhase.End,
              unitId: 'opponent-0',
              location: 'center_torso',
              slotIndex,
              componentType: 'gyro',
              componentName: 'Gyro',
              effect: 'Gyro hit',
              destroyed: true,
            }),
          ),
        );
        const next = source.getSession();
        broadcastNew(() =>
          source.appendEvent(
            createPSRTriggeredEvent({
              gameId: next.id,
              sequence: next.events.length,
              turn: next.currentState.turn,
              phase: GamePhase.End,
              unitId: 'opponent-0',
              reason: 'Gyro hit',
              reasonCode: PSRTrigger.GyroHit,
              triggerSource: PSRTrigger.GyroHit,
              additionalModifier: 3,
              basePilotingSkill: 5,
            }),
          ),
        );
      }
      expect(
        source.getState().units['opponent-0'].componentDamage?.gyroHits,
      ).toBe(2);
      expect(source.getState().units['opponent-0'].pendingPSRs).toHaveLength(2);
      const diceBeforeResolution = consumedDice.length;
      guestChannel.broadcastIntent(
        buildEndPhaseIntent(GUEST_PEER, { phase: GamePhase.End }),
      );
      expect(outcomes[outcomes.length - 1]).toMatchObject({
        outcome: 'applied',
        command: { kind: 'advancePhase' },
      });
      expect(consumedDice.length).toBeGreaterThan(diceBeforeResolution);
      const resolved = source
        .getSession()
        .events.filter((event) => event.type === GameEventType.PSRResolved);
      expect(resolved).toHaveLength(2);
      for (const event of resolved) {
        expect(event.payload).toMatchObject({
          unitId: 'opponent-0',
          roll: 0,
          passed: false,
          reasonCode: PSRTrigger.GyroHit,
          automaticFailure: true,
        });
        expect(event.payload).not.toHaveProperty('targetNumber');
      }
      expect(guestObserved).toHaveLength(source.getSession().events.length);
      await Promise.all([
        hostLog.flushPendingWrites(),
        guestLog.flushPendingWrites(),
      ]);
      for (const storage of [hostLog, guestLog]) {
        const stored = await storage.getEventsForMatch(matchId);
        expect(stored).toHaveLength(source.getSession().events.length);
        const stampedEvents = stored.filter((event) =>
          ['intentId', 'rolls'].some((key) =>
            Object.hasOwn(event.payload, key),
          ),
        );
        expect(stampedEvents).toEqual([]);
        storage.close();
        const recovery = await hydrateRecoverableSessionWithReport(
          matchId,
          storage,
        );
        expect(recovery.session.currentState).toEqual(source.getState());
      }
    } finally {
      await close();
    }
  });
});
