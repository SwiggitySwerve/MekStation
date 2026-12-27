/**
 * Setup shared by the P2P movement and cold-recovery suites: paired match logs
 * over linked documents, peer channels around the real host router, and the
 * fixed dice and phase steps. A suite that uses it imports
 * `@/lib/p2p/localBattleHost` and `fake-indexeddb/auto` first.
 */
import { IDBFactory } from 'fake-indexeddb';
import { deserialize, serialize } from 'node:v8';
import * as Y from 'yjs';

import { InteractiveSession } from '@/engine/InteractiveSession';
import {
  createHostIntentRouter,
  type HostIntentRouterResult,
} from '@/lib/p2p/hostIntentRouter';
import { MatchLogStorage, matchLogStorage } from '@/lib/p2p/matchLogStorage';
import { SeededD6Roller } from '@/simulation/core';
import {
  GameSide,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay';
import { roll2d6, type DiceRoller } from '@/utils/gameplay/diceTypes';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';

import {
  createGameSessionChannel,
  GAME_SESSION_EVENTS_ARRAY,
} from '../gameSessionChannel';
import { linkPeers } from './linkedDocs.test-helpers';

export const HOST_PEER = 'host-peer';
export const GUEST_PEER = 'guest-peer';

export function advanceToNextMovementPhase(
  session: IGameSession,
): IGameSession {
  let next = session;
  // Movement -> WeaponAttack -> PhysicalAttack -> Heat -> End -> Initiative -> Movement
  next = advancePhase(next);
  next = advancePhase(next);
  next = advancePhase(next);
  next = advancePhase(next);
  next = advancePhase(next);
  next = rollInitiative(next, GameSide.Player, () => 6);
  return advancePhase(next);
}

export function countingDiceRoller(
  die1: number,
  die2: number,
): {
  readonly roller: DiceRoller;
  readonly count: () => number;
} {
  let calls = 0;
  return {
    roller: () => {
      calls += 1;
      let first = true;
      return roll2d6(() => {
        if (!first) return die2;
        first = false;
        return die1;
      });
    },
    count: () => calls,
  };
}

/** A fresh IndexedDB with one match log per peer and two linked documents. */
export function openColdRecoveryPeers(prefix: string) {
  const originalClone = Object.getOwnPropertyDescriptor(
    globalThis,
    'structuredClone',
  );
  if (!originalClone) {
    Object.defineProperty(globalThis, 'structuredClone', {
      configurable: true,
      value: <T>(value: T): T => deserialize(serialize(value)) as T,
    });
  }
  matchLogStorage.close();
  const indexedDB = new IDBFactory();
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: indexedDB,
  });
  const hostLog = new MatchLogStorage({
    dbName: `${prefix}-host-recovery`,
    indexedDB,
  });
  const guestLog = new MatchLogStorage({
    dbName: `${prefix}-guest-recovery`,
    indexedDB,
  });
  const hostDoc = new Y.Doc();
  const guestDoc = new Y.Doc();
  linkPeers(hostDoc, guestDoc);

  const close = async (): Promise<void> => {
    hostDoc.destroy();
    guestDoc.destroy();
    await Promise.all([
      hostLog.flushPendingWrites(),
      guestLog.flushPendingWrites(),
      matchLogStorage.flushPendingWrites(),
    ]);
    hostLog.close();
    guestLog.close();
    matchLogStorage.close();
    if (!originalClone) Reflect.deleteProperty(globalThis, 'structuredClone');
  };

  return { hostLog, guestLog, hostDoc, guestDoc, close };
}

/** A started two-unit session on seed 8 that records every d6 it draws. */
export function startStampSession(matchId: string, units: IGameUnit[]) {
  const initial = startGame(
    createGameSession(
      {
        mapRadius: 7,
        turnLimit: 30,
        victoryConditions: ['elimination'],
        optionalRules: [],
        seed: 8,
      },
      units,
      {
        id: matchId,
        hostPeerId: HOST_PEER,
        guestPeerId: GUEST_PEER,
        sideOwners: {
          [GameSide.Player]: HOST_PEER,
          [GameSide.Opponent]: GUEST_PEER,
        },
      },
    ),
    GameSide.Player,
  );
  const consumedDice: number[] = [];
  const seeded = new SeededD6Roller(8).asD6Roller();
  const source = InteractiveSession.fromSession(initial, () => {
    const die = seeded();
    consumedDice.push(die);
    return die;
  });
  return { source, consumedDice };
}

/**
 * Put both peer channels on the pair and route guest intents through the real
 * host router into `source`. `routeMovement` adds the host movement authority
 * for `guest-0`.
 */
export function wirePeers(
  pair: ReturnType<typeof openColdRecoveryPeers>,
  matchId: string,
  source: InteractiveSession,
  onGuestEvent: (event: IGameEvent) => void,
  routeMovement = false,
) {
  const hostChannel = createGameSessionChannel({
    localPeerId: HOST_PEER,
    eventArray: pair.hostDoc.getArray<string>(GAME_SESSION_EVENTS_ARRAY),
    matchId,
    matchLog: pair.hostLog,
  });
  const guestChannel = createGameSessionChannel({
    localPeerId: GUEST_PEER,
    eventArray: pair.guestDoc.getArray<string>(GAME_SESSION_EVENTS_ARRAY),
    matchId,
    matchLog: pair.guestLog,
  });
  const unsubscribeGuest = guestChannel.onPeerEvent(onGuestEvent);
  const outcomes: HostIntentRouterResult[] = [];
  const broadcastNew = (command: () => void): void => {
    const head = source.getSession().events.length;
    command();
    for (const event of source.getSession().events.slice(head)) {
      hostChannel.broadcastEvent(event);
    }
  };
  const router = createHostIntentRouter({
    getSession: () => source.getSession(),
    ...(routeMovement
      ? {
          getTranslationAuthority: () => {
            const cap = source.getMovementCapability('guest-0');
            return {
              grid: source.getGrid(),
              movementByUnit: cap ? new Map([['guest-0', cap]]) : new Map(),
            };
          },
          applyMovement: (cmd) =>
            broadcastNew(() =>
              source.applyMovement(
                cmd.unitId,
                cmd.to,
                cmd.facing,
                cmd.movementType,
                cmd.path,
              ),
            ),
        }
      : {}),
    appendEvent: (event) => broadcastNew(() => source.appendEvent(event)),
    advancePhase: () => broadcastNew(() => source.advancePhase()),
    stand: (unitId) => broadcastNew(() => source.attemptStandUp(unitId)),
    goProne: (unitId) => broadcastNew(() => source.goProne(unitId)),
    changeAltitude: () => undefined,
    activateMovementEnhancement: (unitId, enhancement) =>
      broadcastNew(() =>
        source.activateMovementEnhancement(unitId, enhancement),
      ),
    concede: (side) => broadcastNew(() => source.concede(side)),
    broadcastRejection: (rejection) =>
      hostChannel.broadcastRejection(rejection),
  });
  const unsubscribeIntent = hostChannel.onPeerIntent((intent) => {
    outcomes.push(router.handleIntent(intent));
  });

  const close = async (): Promise<void> => {
    unsubscribeIntent();
    unsubscribeGuest();
    await pair.close();
  };

  return { hostChannel, guestChannel, broadcastNew, outcomes, close };
}

/** `wirePeers` with movement routed and a guest mirror built from live events. */
export function wireMovementPeers(
  pair: ReturnType<typeof openColdRecoveryPeers>,
  matchId: string,
  source: InteractiveSession,
  firstMirror: IGameSession,
) {
  let guestMirror = firstMirror;
  const peers = wirePeers(
    pair,
    matchId,
    source,
    (event) => {
      if (event.sequence === 0) return;
      guestMirror = appendEvent(guestMirror, event);
    },
    true,
  );
  return { ...peers, mirror: (): IGameSession => guestMirror };
}
