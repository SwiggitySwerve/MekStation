/**
 * P2P sync of interactive terrain PSRs (wire-interactive-terrain-psrs PR3).
 * Host translation now emits [MovementDeclared, ...terrain, MovementLocked]
 * with dense sequence numbers. The guest mirror applies them live, and a
 * reconnect replay stream rebuilds the same state.
 */

import * as Y from 'yjs';

import { createHostIntentRouter } from '@/lib/p2p/hostIntentRouter';
import { buildDeclareMovementIntent } from '@/lib/p2p/intentTranslation';
import { createReplayStreamEnvelopes } from '@/lib/p2p/reconnectResponse';
import {
  GameEventType,
  GameSide,
  PSRTrigger,
  type IGameEvent,
  type IPSRTriggeredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import {
  GAME_SESSION_EVENTS_ARRAY,
  applyReplayStreamEvents,
  createGameSessionChannel,
} from '../gameSessionChannel';
import { linkPeers } from './linkedDocs.test-helpers';
import {
  compareSessionsConverged,
  FIXED_TIMESTAMP,
  fixtureConfig,
  fixtureSideOwners,
  fixtureUnits,
  GUEST_PEER,
  HOST_PEER,
} from './sessionSync.test-helpers';

const UNITS = fixtureUnits();
const CONFIG = fixtureConfig();
const OPTIONS = {
  id: 'match-terrain-psr',
  createdAt: FIXED_TIMESTAMP,
  hostPeerId: HOST_PEER,
  guestPeerId: GUEST_PEER,
  sideOwners: fixtureSideOwners(),
};

describe('P2P sync of interactive terrain PSRs', () => {
  let hostDoc: Y.Doc;
  let guestDoc: Y.Doc;

  beforeEach(() => {
    hostDoc = new Y.Doc();
    guestDoc = new Y.Doc();
    linkPeers(hostDoc, guestDoc);
  });

  afterEach(() => {
    hostDoc.destroy();
    guestDoc.destroy();
  });

  it('a guest move into water reaches the guest mirror and a replay rebuild with dense sequences', () => {
    const hostChannel = createGameSessionChannel({
      localPeerId: HOST_PEER,
      eventArray: hostDoc.getArray<string>(GAME_SESSION_EVENTS_ARRAY),
    });
    const guestChannel = createGameSessionChannel({
      localPeerId: GUEST_PEER,
      eventArray: guestDoc.getArray<string>(GAME_SESSION_EVENTS_ARRAY),
    });
    let guestSession = createGameSession(CONFIG, UNITS, OPTIONS);
    const unsubscribeGuest = guestChannel.onPeerEvent((event) => {
      guestSession = appendEvent(guestSession, event);
    });

    // Host reaches the Movement phase through real events, broadcasting each.
    let hostSession = createGameSession(CONFIG, UNITS, OPTIONS);
    const setupStart = hostSession.events.length;
    hostSession = startGame(hostSession, GameSide.Player);
    hostSession = rollInitiative(hostSession, GameSide.Player, () => 6);
    hostSession = advancePhase(hostSession);
    for (const event of hostSession.events.slice(setupStart)) {
      hostChannel.broadcastEvent(event);
    }

    const guestUnit = hostSession.currentState.units['guest-0'];
    const to = { q: guestUnit.position.q, r: guestUnit.position.r + 1 };
    const grid = createHexGrid({ radius: 8 });
    const target = grid.hexes.get(`${to.q},${to.r}`)!;
    grid.hexes.set(`${to.q},${to.r}`, {
      ...target,
      terrain: JSON.stringify([{ type: TerrainType.Water, level: 1 }]),
    });

    const beforeMove = hostSession.events.length;
    const router = createHostIntentRouter({
      getSession: () => hostSession,
      getTranslationAuthority: () => ({
        grid,
        movementByUnit: new Map([
          ['guest-0', { walkMP: 4, runMP: 6, jumpMP: 0 }],
        ]),
        // The water is rolled on the way, with the host's dice: a pass.
        diceRoller: diceRollerFromD6(() => 6),
      }),
      appendEvent: (event: IGameEvent) => {
        hostSession = appendEvent(hostSession, event);
        hostChannel.broadcastEvent(event);
      },
      concede: () => undefined,
      stand: () => undefined,
      goProne: () => undefined,
      changeAltitude: () => undefined,
      activateMovementEnhancement: () => undefined,
      advancePhase: () => undefined,
      broadcastRejection: () => undefined,
    });
    const unsubscribeHost = hostChannel.onPeerIntent((intent) => {
      router.handleIntent(intent);
    });
    guestChannel.broadcastIntent(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: guestUnit.position,
        to,
        facing: guestUnit.facing,
        movementType: 'walk' as never,
        mpUsed: 1,
        heatGenerated: 0,
      }),
    );
    unsubscribeHost();
    unsubscribeGuest();

    const moveEvents = hostSession.events.slice(beforeMove);
    expect(moveEvents.map((event) => event.type)).toEqual([
      GameEventType.MovementDeclared,
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.MovementLocked,
    ]);
    expect(moveEvents.map((event) => event.sequence)).toEqual([
      beforeMove,
      beforeMove + 1,
      beforeMove + 2,
      beforeMove + 3,
    ]);
    expect((moveEvents[1].payload as IPSRTriggeredPayload).reasonCode).toBe(
      PSRTrigger.EnteringWater,
    );

    // Live guest mirror converges with the host, PSR rolled once.
    compareSessionsConverged(hostSession, guestSession);
    expect(guestSession.currentState.units['guest-0'].pendingPSRs).toEqual([]);

    // Reconnect: a fresh mirror rebuilt from the replay stream converges too,
    // even with the events chunked and delivered out of order.
    let rebuilt = createGameSession(CONFIG, UNITS, OPTIONS);
    const envelopes = createReplayStreamEnvelopes(
      OPTIONS.id,
      hostSession.events.slice(1),
      2,
    );
    applyReplayStreamEvents([...envelopes].reverse(), (event) => {
      rebuilt = appendEvent(rebuilt, event);
    });
    compareSessionsConverged(hostSession, rebuilt);
  });
});
