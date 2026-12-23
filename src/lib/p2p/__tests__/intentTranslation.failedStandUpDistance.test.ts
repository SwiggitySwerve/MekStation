/**
 * Focused regression tests for G8 P2P failed stand-up distance parity:
 * both P2P movement paths (`translateDeclareMovement` inline with `diceRoller`
 * or automatic failure, and `createHostIntentRouter` -> `InteractiveSession.applyMovement`
 * host-owned command route) reuse `applyInteractiveSessionMovement` and MUST
 * emit explicit `hexesMoved: 0`, accurate spent MP/heat/rolls/consequences,
 * +0 TMM, and byte-identical mirror/replay/IndexedDB cold recovery.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json:12` `goalPins.megamek`):
 * - `megamek/src/megamek/common/moves/MoveStep.java:580` (`delta_distance`)
 * - `megamek/src/megamek/common/moves/GetUpStep.java:62-63`
 * - `megamek/src/megamek/server/totalwarfare/MovePathHandler.java:1070,1234-1236,3037-3063`
 * - `megamek/src/megamek/common/compute/Compute.java:3055-3060,3099-3146`
 */

import { describe, expect, it, jest } from '@jest/globals';

import '@/lib/p2p/localBattleHost';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { deserialize, serialize } from 'node:v8';
import * as Y from 'yjs';

import type { IAdaptedUnit } from '@/engine/types';

import { InteractiveSession } from '@/engine/InteractiveSession';
import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions.movement';
import { hydrateRecoverableSessionWithReport } from '@/engine/InteractiveSession.persistence';
import { MatchLogStorage, matchLogStorage } from '@/lib/p2p/matchLogStorage';
import { createReplayStreamEnvelopes } from '@/lib/p2p/reconnectResponse';
import { SeededRandom } from '@/simulation/core';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
  PSRTrigger,
  TerrainType,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IPSRResolvedPayload,
} from '@/types/gameplay';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import { roll2d6, type DiceRoller } from '@/utils/gameplay/diceTypes';
import {
  createCriticalHitResolvedEvent,
  createUnitFellEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  declareMovement,
  lockMovement,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { calculateTMM } from '@/utils/gameplay/toHit/movementModifiers';
import { buildWeaponAttackTargetToHitState } from '@/utils/gameplay/toHit/stateHydration';

import {
  applyReplayStreamEvents,
  createGameSessionChannel,
  GAME_SESSION_EVENTS_ARRAY,
} from '../gameSessionChannel';
import {
  createHostIntentRouter,
  type HostIntentRouterResult,
} from '../hostIntentRouter';
import {
  buildDeclareMovementIntent,
  translateIntentToEvents,
} from '../intentTranslation';
import { applyMirrorEvent, createMirrorSession } from '../mirrorSession';
import { linkPeers } from './linkedDocs.test-helpers';

const FIXED_TIMESTAMP = '2026-12-13T00:00:00.000Z';
const HOST_PEER = 'host-peer';
const GUEST_PEER = 'guest-peer';
const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const S1: IHexCoordinate = { q: 0, r: 1 };

const WALK5_RUN8_MEK: IMovementCapability = {
  walkMP: 5,
  runMP: 8,
  jumpMP: 0,
  movementHeatProfile: 'mek',
};

function makeUnits(): readonly IGameUnit[] {
  const { armorByLocation, structureByLocation } = turnUnit('p');
  const body = { tonnage: 50, armorByLocation, structureByLocation };
  return [
    {
      id: 'host-0',
      name: 'Wasp',
      side: GameSide.Player,
      unitRef: 'wsp-1a',
      pilotRef: 'p-host',
      gunnery: 4,
      piloting: 5,
      ...body,
    },
    {
      id: 'guest-0',
      name: 'Wolverine',
      side: GameSide.Opponent,
      unitRef: 'wvr-6r',
      pilotRef: 'p-guest',
      gunnery: 4,
      piloting: 5,
      ...body,
    },
  ];
}

function advanceToNextMovementPhase(session: IGameSession): IGameSession {
  let next = session;
  next = advancePhase(next);
  next = advancePhase(next);
  next = advancePhase(next);
  next = advancePhase(next);
  next = advancePhase(next);
  next = rollInitiative(next, GameSide.Player, () => 6);
  return advancePhase(next);
}

function makeWaterGrid(): IHexGrid {
  const base = createHexGrid({ radius: 8 });
  const hexes = new Map(base.hexes);
  const key = coordToKey(S1);
  const existing = hexes.get(key);
  if (!existing) throw new Error(`Missing hex ${key}`);
  hexes.set(key, {
    ...existing,
    terrain: JSON.stringify([{ type: TerrainType.Water, level: 1 }]),
  });
  return { config: base.config, hexes };
}

function createProneP2PSession(options?: {
  readonly destroyedGyro?: boolean;
}): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 30,
      victoryConditions: ['destroy_all'],
      optionalRules: [],
    },
    makeUnits(),
    {
      id: 'p2p-g8-failed-stand',
      createdAt: FIXED_TIMESTAMP,
      hostPeerId: HOST_PEER,
      guestPeerId: GUEST_PEER,
      sideOwners: {
        [GameSide.Player]: HOST_PEER,
        [GameSide.Opponent]: GUEST_PEER,
      },
    },
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  session = advancePhase(session);

  const hostPos = session.currentState.units['host-0'].position;
  session = declareMovement(
    session,
    'host-0',
    hostPos,
    { q: -4, r: 0 },
    Facing.North,
    MovementType.Stationary,
    0,
    0,
    [{ q: -4, r: 0 }],
  );
  session = lockMovement(session, 'host-0');

  const guestPos = session.currentState.units['guest-0'].position;
  session = declareMovement(
    session,
    'guest-0',
    guestPos,
    ORIGIN,
    Facing.North,
    MovementType.Stationary,
    0,
    0,
    [ORIGIN],
  );
  session = lockMovement(session, 'guest-0');

  session = advanceToNextMovementPhase(session);

  session = appendEvent(
    session,
    createUnitFellEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      GamePhase.Movement,
      'guest-0',
      0,
      Facing.North,
      0,
      undefined,
      'Prone before guest movement',
    ),
  );

  if (options?.destroyedGyro) {
    for (let hit = 0; hit < 2; hit += 1) {
      session = appendEvent(
        session,
        createCriticalHitResolvedEvent(
          session.id,
          session.events.length,
          session.currentState.turn,
          GamePhase.Movement,
          'guest-0',
          'center_torso',
          hit,
          'gyro',
          'Gyro',
          'gyro_hit',
          hit === 1,
        ),
      );
    }
  }

  return session;
}

function countingDiceRoller(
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

describe('G8: P2P failed stand-up records explicit zero hexesMoved and matches InteractiveSession', () => {
  it('inline translateIntentToEvents failed stand-up (rolled fail & destroyed-gyro auto-fail) stamps hexesMoved: 0, +0 TMM, and matches applyInteractiveSessionMovement', () => {
    const randomSpy = jest.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random must never be called during P2P movement');
    });

    try {
      const waterGrid = makeWaterGrid();
      const proneSession = createProneP2PSession();
      const failDice = countingDiceRoller(1, 2);

      const intent = buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: S1,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 1,
        heatGenerated: 0,
        path: [ORIGIN, S1],
      });

      const translated = translateIntentToEvents(intent, proneSession, {
        grid: waterGrid,
        movementByUnit: new Map([['guest-0', WALK5_RUN8_MEK]]),
        diceRoller: failDice.roller,
      });

      expect(translated.ok).toBe(true);
      if (!translated.ok) return;
      expect(translated.events.map((e) => e.type)).toEqual([
        GameEventType.PSRTriggered,
        GameEventType.PSRResolved,
        GameEventType.MovementDeclared,
        GameEventType.MovementLocked,
        GameEventType.UnitFell,
        GameEventType.DamageApplied,
        GameEventType.PilotHit,
      ]);

      const declared = translated.events[2].payload as IMovementDeclaredPayload;
      expect(declared).toMatchObject({
        from: ORIGIN,
        to: ORIGIN,
        facing: Facing.North,
        movementType: MovementType.Walk,
        mpUsed: 2,
        heatGenerated: 1,
        path: [ORIGIN],
        standUpAttempt: true,
        standUpSucceeded: false,
        standUpMode: 'normal',
        hexesMoved: 0,
      });

      // Exact payload parity with direct applyInteractiveSessionMovement.
      const directDice = countingDiceRoller(1, 2);
      const directSession = applyInteractiveSessionMovement({
        session: proneSession,
        grid: waterGrid,
        movementByUnit: new Map([['guest-0', WALK5_RUN8_MEK]]),
        unitId: 'guest-0',
        to: S1,
        facing: Facing.South,
        movementType: MovementType.Walk,
        path: [ORIGIN, S1],
        diceRoller: directDice.roller,
      });
      const directDeclared = directSession.events
        .slice(proneSession.events.length)
        .find((e) => e.type === GameEventType.MovementDeclared)
        ?.payload as IMovementDeclaredPayload;
      expect(declared).toEqual(directDeclared);

      const folded = translated.events.reduce(appendEvent, proneSession);
      const guestUnit = folded.currentState.units['guest-0'];
      expect(guestUnit).toMatchObject({
        position: ORIGIN,
        facing: Facing.North,
        prone: true,
        hexesMovedThisTurn: 0,
        heat: 1,
        lockState: LockState.Locked,
      });
      const target = buildWeaponAttackTargetToHitState(guestUnit, false);
      expect(calculateTMM(target.movementType, target.hexesMoved).value).toBe(
        0,
      );

      // Destroyed gyro impossible stand-up: 0 dice rolled, automaticFailure, hexesMoved: 0.
      const gyroSession = createProneP2PSession({ destroyedGyro: true });
      const zeroDice = countingDiceRoller(6, 6);
      const gyroResult = translateIntentToEvents(intent, gyroSession, {
        grid: waterGrid,
        movementByUnit: new Map([['guest-0', WALK5_RUN8_MEK]]),
        diceRoller: zeroDice.roller,
      });
      expect(zeroDice.count()).toBe(0);
      expect(gyroResult.ok).toBe(true);
      if (!gyroResult.ok) return;
      expect(gyroResult.events[1].payload as IPSRResolvedPayload).toMatchObject(
        {
          automaticFailure: true,
          passed: false,
          reasonCode: PSRTrigger.StandingUp,
        },
      );
      expect(
        gyroResult.events[2].payload as IMovementDeclaredPayload,
      ).toMatchObject({
        mpUsed: 2,
        heatGenerated: 1,
        hexesMoved: 0,
        standUpAttempt: true,
        standUpSucceeded: false,
      });
      const foldedGyro = gyroResult.events.reduce(appendEvent, gyroSession);
      expect(foldedGyro.currentState.units['guest-0'].hexesMovedThisTurn).toBe(
        0,
      );
    } finally {
      randomSpy.mockRestore();
    }
  });

  it('host-owned P2P applyMovement command route failing stand-up stamps hexesMoved: 0 and converges across live mirror, replay stream, and IndexedDB recovery', async () => {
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
      dbName: 'p2p-g8-host-recovery',
      indexedDB,
    });
    const guestLog = new MatchLogStorage({
      dbName: 'p2p-g8-guest-recovery',
      indexedDB,
    });
    const hostDoc = new Y.Doc();
    const guestDoc = new Y.Doc();
    linkPeers(hostDoc, guestDoc);

    const matchId = 'p2p-g8-failed-stand-recovery';
    const units = makeUnits();
    const config = {
      mapRadius: 7,
      turnLimit: 30,
      victoryConditions: ['destroy_all'],
      optionalRules: [],
      seed: 91,
    };
    const sessionOptions = {
      id: matchId,
      createdAt: FIXED_TIMESTAMP,
      hostPeerId: HOST_PEER,
      guestPeerId: GUEST_PEER,
      sideOwners: {
        [GameSide.Player]: HOST_PEER,
        [GameSide.Opponent]: GUEST_PEER,
      },
    };

    let initial = createGameSession(config, units, sessionOptions);
    initial = startGame(initial, GameSide.Player);
    initial = rollInitiative(initial, GameSide.Player, () => 6);
    initial = advancePhase(initial);
    const guestStart = initial.currentState.units['guest-0'];
    initial = appendEvent(
      initial,
      createUnitFellEvent(
        initial.id,
        initial.events.length,
        initial.currentState.turn,
        GamePhase.Movement,
        'guest-0',
        0,
        guestStart.facing,
        0,
        undefined,
        'Prone before host-command movement',
      ),
    );
    const dest: IHexCoordinate = {
      q: guestStart.position.q,
      r: guestStart.position.r + 1,
    };

    const adaptedHost: IAdaptedUnit = {
      ...initial.currentState.units['host-0'],
      weapons: [],
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      movementHeatProfile: 'mek',
    };
    const adaptedGuest: IAdaptedUnit = {
      ...initial.currentState.units['guest-0'],
      weapons: [],
      walkMP: 5,
      runMP: 8,
      jumpMP: 0,
      movementHeatProfile: 'mek',
    };

    const source = InteractiveSession.fromHydratedSession(initial, {
      random: new SeededRandom(91),
      d6Roller: () => 1, // 1+1 = 2 < TN 5 -> guaranteed failed stand-up
      playerUnits: [adaptedHost],
      opponentUnits: [adaptedGuest],
      suppressOutcomePublication: true,
    });

    const hostChannel = createGameSessionChannel({
      localPeerId: HOST_PEER,
      eventArray: hostDoc.getArray<string>(GAME_SESSION_EVENTS_ARRAY),
      matchId,
      matchLog: hostLog,
    });
    const guestChannel = createGameSessionChannel({
      localPeerId: GUEST_PEER,
      eventArray: guestDoc.getArray<string>(GAME_SESSION_EVENTS_ARRAY),
      matchId,
      matchLog: guestLog,
    });

    let guestMirror = createMirrorSession(config, units, sessionOptions);
    const unsubscribeGuest = guestChannel.onPeerEvent((event) => {
      if (event.sequence === 0) return;
      guestMirror = applyMirrorEvent(guestMirror, event);
    });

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
      getTranslationAuthority: () => {
        const cap = source.getMovementCapability('guest-0');
        return {
          grid: source.getGrid(),
          movementByUnit: cap ? new Map([['guest-0', cap]]) : new Map(),
        };
      },
      appendEvent: (event) => broadcastNew(() => source.appendEvent(event)),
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
      advancePhase: () => broadcastNew(() => source.advancePhase()),
      stand: (unitId) => broadcastNew(() => source.attemptStandUp(unitId)),
      goProne: (unitId) => broadcastNew(() => source.goProne(unitId)),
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

    try {
      for (const event of source.getSession().events) {
        hostChannel.broadcastEvent(event);
      }

      const beforeCount = source.getSession().events.length;
      guestChannel.broadcastIntent(
        buildDeclareMovementIntent(GUEST_PEER, {
          unitId: 'guest-0',
          from: guestStart.position,
          to: dest,
          facing: Facing.South,
          movementType: MovementType.Walk,
          mpUsed: 1,
          heatGenerated: 0,
          path: [guestStart.position, dest],
        }),
      );

      expect(outcomes).toMatchObject([
        { outcome: 'applied', command: { kind: 'applyMovement' } },
      ]);

      const emitted = source.getSession().events.slice(beforeCount);
      expect(emitted.map((e) => e.type)).toEqual([
        GameEventType.PSRTriggered,
        GameEventType.PSRResolved,
        GameEventType.MovementDeclared,
        GameEventType.MovementLocked,
        GameEventType.UnitFell,
        GameEventType.DamageApplied,
        GameEventType.PilotHit,
      ]);
      expect(emitted[2].payload as IMovementDeclaredPayload).toMatchObject({
        from: guestStart.position,
        to: guestStart.position,
        facing: guestStart.facing,
        mpUsed: 2,
        heatGenerated: 1,
        path: [guestStart.position],
        standUpAttempt: true,
        standUpSucceeded: false,
        hexesMoved: 0,
      });

      const hostUnit = source.getState().units['guest-0'];
      expect(hostUnit).toMatchObject({
        prone: true,
        hexesMovedThisTurn: 0,
        heat: 1,
        lockState: LockState.Locked,
      });
      expect(
        calculateTMM(hostUnit.movementThisTurn, hostUnit.hexesMovedThisTurn)
          .value,
      ).toBe(0);

      // Live guest mirror matches host byte-identically.
      expect(JSON.stringify(guestMirror.currentState)).toBe(
        JSON.stringify(source.getState()),
      );
      expect(guestMirror.currentState.units['guest-0'].hexesMovedThisTurn).toBe(
        0,
      );

      // Reconnect replay stream converges byte-identically out-of-order.
      let rebuilt = createMirrorSession(config, units, sessionOptions);
      const envelopes = createReplayStreamEnvelopes(
        matchId,
        source.getSession().events.slice(1),
        2,
      );
      applyReplayStreamEvents([...envelopes].reverse(), (event) => {
        rebuilt = applyMirrorEvent(rebuilt, event);
      });
      expect(JSON.stringify(rebuilt.currentState)).toBe(
        JSON.stringify(source.getState()),
      );

      // IndexedDB cold recovery on both peers converges with hexesMovedThisTurn === 0.
      await Promise.all([
        hostLog.flushPendingWrites(),
        guestLog.flushPendingWrites(),
      ]);
      for (const storage of [hostLog, guestLog] as const) {
        storage.close();
        const recovery = await hydrateRecoverableSessionWithReport(
          matchId,
          storage,
        );
        expect(recovery.session.currentState).toEqual(source.getState());
        expect(
          recovery.session.currentState.units['guest-0'].hexesMovedThisTurn,
        ).toBe(0);
      }
    } finally {
      unsubscribeIntent();
      unsubscribeGuest();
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
      if (!originalClone) {
        Reflect.deleteProperty(globalThis, 'structuredClone');
      }
    }
  });
});
