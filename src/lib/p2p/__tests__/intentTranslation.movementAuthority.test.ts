/**
 * Phase 2 P2P fallback movement authority tests.
 *
 * Verifies `translateDeclareMovement` and `createHostIntentRouter` delegate to
 * the authoritative interactive movement rules (`applyInteractiveSessionMovement`
 * or host-owned `applyMovement` command when prone requires a PSR roll) instead
 * of bypassing live occupancy, stand-up PSR resolution, `hexesMoved`, or fog
 * isolation.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - `megamek/src/megamek/common/moves/GetUpStep.java:62-63`
 * - `megamek/src/megamek/common/moves/MovePath.java:1687-1701`
 * - `megamek/src/megamek/common/Entity.java:9083-9089`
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
import { modeAvailability } from '@/lib/multiplayer/modeAvailability';
import {
  createHostIntentRouter,
  type HostIntentRouterResult,
} from '@/lib/p2p/hostIntentRouter';
import {
  buildDeclareMovementIntent,
  type IIntentTranslationAuthorityContext,
  translateIntentToEvents,
} from '@/lib/p2p/intentTranslation';
import { MatchLogStorage, matchLogStorage } from '@/lib/p2p/matchLogStorage';
import { createReplayStreamEnvelopes } from '@/lib/p2p/reconnectResponse';
import { SeededD6Roller, SeededRandom } from '@/simulation/core';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
  PSRTrigger,
  TerrainType,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IHex,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IPSRResolvedPayload,
  type IPSRTriggeredPayload,
} from '@/types/gameplay';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import { roll2d6, type DiceRoller } from '@/utils/gameplay/diceTypes';
import {
  createCriticalHitResolvedEvent,
  createUnitDestroyedEvent,
  createUnitFellEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  declareMovement,
  endGame,
  lockMovement,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';

import {
  applyReplayStreamEvents,
  createGameSessionChannel,
  GAME_SESSION_EVENTS_ARRAY,
} from '../gameSessionChannel';
import { p2pCommandAvailability } from '../p2pCommandGate';
import { linkPeers } from './linkedDocs.test-helpers';

const FIXED_TIMESTAMP = '2026-12-12T00:00:00.000Z';
const HOST_PEER = 'host-peer';
const GUEST_PEER = 'guest-peer';
const ROGUE_PEER = 'rogue-peer';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const S1: IHexCoordinate = { q: 0, r: 1 };
const S2: IHexCoordinate = { q: 0, r: 2 };
const S12: IHexCoordinate = { q: 0, r: 12 };

const WALK4_RUN6_JUMP4: IMovementCapability = {
  walkMP: 4,
  runMP: 6,
  jumpMP: 4,
  movementHeatProfile: 'mek',
};

function makeUnits(options?: {
  readonly guestUnitOverrides?: Partial<IGameUnit>;
  readonly extra?: readonly IGameUnit[];
}): readonly IGameUnit[] {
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
      name: 'Marauder',
      side: GameSide.Opponent,
      unitRef: 'mad-3r',
      pilotRef: 'p-guest',
      gunnery: 4,
      piloting: 5,
      ...body,
      ...(options?.guestUnitOverrides ?? {}),
    },
    ...(options?.extra ?? []),
  ];
}

interface IGridEdit {
  readonly coord: IHexCoordinate;
  readonly terrain?: string;
  readonly elevation?: number;
  readonly occupantId?: string | null;
}

function makeGrid(radius: number, edits: readonly IGridEdit[] = []): IHexGrid {
  const base = createHexGrid({ radius });
  const hexes = new Map<string, IHex>(base.hexes);
  for (const edit of edits) {
    const key = coordToKey(edit.coord);
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Missing hex ${key}`);
    hexes.set(key, {
      ...existing,
      ...(edit.terrain !== undefined ? { terrain: edit.terrain } : {}),
      ...(edit.elevation !== undefined ? { elevation: edit.elevation } : {}),
      ...(edit.occupantId !== undefined ? { occupantId: edit.occupantId } : {}),
    });
  }
  return { config: base.config, hexes };
}

interface IUnitPlacementSetup {
  readonly position?: IHexCoordinate;
  readonly facing?: Facing;
  readonly prone?: boolean;
  readonly destroyed?: boolean;
  readonly destroyedGyro?: boolean;
}

function advanceToNextMovementPhase(session: IGameSession): IGameSession {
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

/**
 * Build a 100% event-sourced owned Movement-phase session with exact unit
 * placements, facings, prone/destroyed/gyro state, and fog-of-war config.
 */
function movementSession(options?: {
  readonly units?: readonly IGameUnit[];
  readonly guestUnitOverrides?: Partial<IGameUnit>;
  readonly placements?: Readonly<Record<string, IUnitPlacementSetup>>;
  readonly mapRadius?: number;
  readonly fogOfWar?: boolean;
  readonly completed?: boolean;
}): IGameSession {
  const units =
    options?.units ??
    makeUnits({ guestUnitOverrides: options?.guestUnitOverrides });
  let session = createGameSession(
    {
      mapRadius: options?.mapRadius ?? 14,
      turnLimit: 30,
      victoryConditions: ['destroy_all'],
      optionalRules: [],
      ...(options?.fogOfWar ? { fogOfWar: true } : {}),
    },
    units,
    {
      id: 'match-p2p-move-authority',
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
  session = advancePhase(session); // Turn 1 Movement

  const defaultPlacements: Record<string, IUnitPlacementSetup> = {
    'host-0': { position: { q: -4, r: 0 }, facing: Facing.North },
    'guest-0': { position: ORIGIN, facing: Facing.South },
  };
  for (const unit of units) {
    const setup: IUnitPlacementSetup = {
      ...(defaultPlacements[unit.id] ?? {}),
      ...(options?.placements?.[unit.id] ?? {}),
    };
    const current = session.currentState.units[unit.id];
    const targetPos = setup.position ?? current.position;
    const targetFacing = setup.facing ?? current.facing;
    session = declareMovement(
      session,
      unit.id,
      current.position,
      targetPos,
      targetFacing,
      MovementType.Stationary,
      0,
      0,
      [targetPos],
    );
    session = lockMovement(session, unit.id);
  }

  session = advanceToNextMovementPhase(session); // Turn 2 Movement (clean Pending state)

  for (const unit of units) {
    const setup = options?.placements?.[unit.id];
    if (!setup) continue;
    if (setup.prone) {
      session = appendEvent(
        session,
        createUnitFellEvent(
          session.id,
          session.events.length,
          session.currentState.turn,
          GamePhase.Movement,
          unit.id,
          0,
          setup.facing ?? session.currentState.units[unit.id].facing,
          0,
          undefined,
          'Fell before movement',
        ),
      );
    }
    if (setup.destroyedGyro) {
      for (let hit = 0; hit < 2; hit += 1) {
        session = appendEvent(
          session,
          createCriticalHitResolvedEvent(
            session.id,
            session.events.length,
            session.currentState.turn,
            GamePhase.Movement,
            unit.id,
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
    if (setup.destroyed) {
      session = appendEvent(
        session,
        createUnitDestroyedEvent(
          session.id,
          session.events.length,
          session.currentState.turn,
          GamePhase.Movement,
          unit.id,
          'ct_destroyed',
        ),
      );
    }
  }

  if (options?.completed) {
    session = endGame(session, GameSide.Player, 'destruction');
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

describe('Phase 2 P2P fallback movement authority', () => {
  describe('live occupancy enforcement & grid hygiene', () => {
    it('rejects moving onto a destination hex occupied by a live enemy or allied unit (no raw-grid bypass)', () => {
      // Raw grid has occupantId: null everywhere; live positions live on session.currentState.units.
      const cleanGrid = makeGrid(8);

      const enemyOccupiedSession = movementSession({
        placements: {
          'host-0': { position: S1, facing: Facing.North },
        },
      });
      const walkIntoEnemy = translateIntentToEvents(
        buildDeclareMovementIntent(GUEST_PEER, {
          unitId: 'guest-0',
          from: ORIGIN,
          to: S1,
          facing: Facing.South,
          movementType: MovementType.Walk,
          mpUsed: 1,
          heatGenerated: 1,
          path: [ORIGIN, S1],
        }),
        enemyOccupiedSession,
        {
          grid: cleanGrid,
          movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
        },
      );
      expect(walkIntoEnemy).toMatchObject({
        ok: false,
        reason: 'unsupported-intent',
      });

      const jumpOntoEnemy = translateIntentToEvents(
        buildDeclareMovementIntent(GUEST_PEER, {
          unitId: 'guest-0',
          from: ORIGIN,
          to: S1,
          facing: Facing.South,
          movementType: MovementType.Jump,
          mpUsed: 1,
          heatGenerated: 3,
        }),
        enemyOccupiedSession,
        {
          grid: cleanGrid,
          movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
        },
      );
      expect(jumpOntoEnemy).toMatchObject({
        ok: false,
        reason: 'unsupported-intent',
      });

      // Live allied occupant must also block destination.
      const allyUnits = makeUnits({
        extra: [
          {
            id: 'guest-1',
            name: 'Locust',
            side: GameSide.Opponent,
            unitRef: 'lct-1v',
            pilotRef: 'p-guest-1',
            gunnery: 4,
            piloting: 5,
          },
        ],
      });
      const allyOccupiedSession = movementSession({
        units: allyUnits,
        placements: {
          'guest-1': { position: S1, facing: Facing.North },
        },
      });
      const walkIntoAlly = translateIntentToEvents(
        buildDeclareMovementIntent(GUEST_PEER, {
          unitId: 'guest-0',
          from: ORIGIN,
          to: S1,
          facing: Facing.South,
          movementType: MovementType.Walk,
          mpUsed: 1,
          heatGenerated: 1,
          path: [ORIGIN, S1],
        }),
        allyOccupiedSession,
        {
          grid: cleanGrid,
          movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
        },
      );
      expect(walkIntoAlly).toMatchObject({
        ok: false,
        reason: 'unsupported-intent',
      });
      const throughAlly = translateIntentToEvents(
        buildDeclareMovementIntent(GUEST_PEER, {
          unitId: 'guest-0',
          from: ORIGIN,
          to: S2,
          facing: Facing.South,
          movementType: MovementType.Walk,
          mpUsed: 2,
          heatGenerated: 1,
          path: [ORIGIN, S1, S2],
        }),
        allyOccupiedSession,
        {
          grid: cleanGrid,
          movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
        },
      );
      expect(throughAlly.ok).toBe(true);
    });

    it('blocks ground path through an occupied intermediate hex while allowing Jump over it, and ignores destroyed units / stale grid occupants', () => {
      const cleanGrid = makeGrid(8);
      const blockerSession = movementSession({
        placements: {
          'host-0': { position: S1, facing: Facing.North },
        },
      });
      const authority: IIntentTranslationAuthorityContext = {
        grid: cleanGrid,
        movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
      };

      const groundThroughBlocker = translateIntentToEvents(
        buildDeclareMovementIntent(GUEST_PEER, {
          unitId: 'guest-0',
          from: ORIGIN,
          to: S2,
          facing: Facing.South,
          movementType: MovementType.Walk,
          mpUsed: 2,
          heatGenerated: 1,
          path: [ORIGIN, S1, S2],
        }),
        blockerSession,
        authority,
      );
      expect(groundThroughBlocker).toMatchObject({
        ok: false,
        reason: 'unsupported-intent',
      });

      const jumpOverBlocker = translateIntentToEvents(
        buildDeclareMovementIntent(GUEST_PEER, {
          unitId: 'guest-0',
          from: ORIGIN,
          to: S2,
          facing: Facing.South,
          movementType: MovementType.Jump,
          mpUsed: 2,
          heatGenerated: 3,
        }),
        blockerSession,
        authority,
      );
      expect(jumpOverBlocker.ok).toBe(true);

      // Destroyed enemy at S1 + stale occupantId on raw grid must NOT block entry.
      const staleGrid = makeGrid(8, [{ coord: S1, occupantId: 'host-0' }]);
      const destroyedBlockerSession = movementSession({
        placements: {
          'host-0': { position: S1, destroyed: true },
        },
      });
      const intoClearedHex = translateIntentToEvents(
        buildDeclareMovementIntent(GUEST_PEER, {
          unitId: 'guest-0',
          from: ORIGIN,
          to: S1,
          facing: Facing.South,
          movementType: MovementType.Walk,
          mpUsed: 1,
          heatGenerated: 1,
          path: [ORIGIN, S1],
        }),
        destroyedBlockerSession,
        {
          grid: staleGrid,
          movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
        },
      );
      expect(intoClearedHex.ok).toBe(true);
    });
  });

  describe('fog-of-war isolation', () => {
    it('enforces live occupancy against fog-hidden enemies without leaking occupation or coordinates, and keeps out-of-range probes indistinguishable', () => {
      // Level-3 hill at S1 blocks LOS between ORIGIN and S2/S12.
      const hillGrid = makeGrid(14, [{ coord: S1, elevation: 3 }]);
      const authority: IIntentTranslationAuthorityContext = {
        grid: hillGrid,
        movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
      };

      // Reachable Jump over hill onto hidden enemy at S2 -> rejected, no "occupied" leak.
      const hiddenReachableSession = movementSession({
        fogOfWar: true,
        placements: {
          'host-0': { position: S2, facing: Facing.North },
        },
      });
      const jumpOntoHidden = translateIntentToEvents(
        buildDeclareMovementIntent(GUEST_PEER, {
          unitId: 'guest-0',
          from: ORIGIN,
          to: S2,
          facing: Facing.South,
          movementType: MovementType.Jump,
          mpUsed: 2,
          heatGenerated: 3,
        }),
        hiddenReachableSession,
        authority,
      );
      expect(jumpOntoHidden).toEqual({
        ok: false,
        reason: 'unsupported-intent',
        detail: 'Movement is not legal',
      });

      // Out-of-range probe at S12 must yield the EXACT same rejection whether hidden enemy is there or not.
      const emptyProbeSession = movementSession({
        fogOfWar: true,
        placements: {
          'host-0': { position: { q: -10, r: 0 }, facing: Facing.North },
        },
      });
      const hiddenOutOfRangeSession = movementSession({
        fogOfWar: true,
        placements: {
          'host-0': { position: S12, facing: Facing.North },
        },
      });
      const probeIntent = buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: S12,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 1,
        heatGenerated: 1,
      });
      const emptyProbe = translateIntentToEvents(
        probeIntent,
        emptyProbeSession,
        authority,
      );
      const occupiedProbe = translateIntentToEvents(
        probeIntent,
        hiddenOutOfRangeSession,
        authority,
      );
      expect(emptyProbe.ok).toBe(false);
      expect(occupiedProbe).toEqual(emptyProbe);

      // Visible enemy at S1 on clear grid still returns explicit occupied rejection.
      const clearGrid = makeGrid(14);
      const visibleSession = movementSession({
        fogOfWar: true,
        placements: {
          'host-0': { position: S1, facing: Facing.North },
        },
      });
      const walkIntoVisible = translateIntentToEvents(
        buildDeclareMovementIntent(GUEST_PEER, {
          unitId: 'guest-0',
          from: ORIGIN,
          to: S1,
          facing: Facing.South,
          movementType: MovementType.Walk,
          mpUsed: 1,
          heatGenerated: 1,
          path: [ORIGIN, S1],
        }),
        visibleSession,
        {
          grid: clearGrid,
          movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
        },
      );
      expect(walkIntoVisible).toMatchObject({
        ok: false,
        reason: 'unsupported-intent',
      });
      if (!walkIntoVisible.ok) {
        expect(walkIntoVisible.detail?.toLowerCase()).toContain('occupied');
      }
    });
  });

  describe('malformed paths, client price resistance, MovementDeclared hexesMoved & lock', () => {
    it('rejects malformed paths (empty, wrong endpoints, non-adjacent teleport) and matches applyInteractiveSessionMovement hexesMoved + lock', () => {
      const woodsGrid = makeGrid(8, [
        { coord: S1, terrain: TerrainType.LightWoods },
      ]);
      const session = movementSession();
      const authority: IIntentTranslationAuthorityContext = {
        grid: woodsGrid,
        movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
      };

      const badPaths: readonly (readonly IHexCoordinate[])[] = [
        [],
        [S1, S2], // wrong start
        [ORIGIN, S1], // wrong end for to=S2
        [ORIGIN, S2], // non-adjacent teleport for Walk
      ];
      for (const path of badPaths) {
        const res = translateIntentToEvents(
          buildDeclareMovementIntent(GUEST_PEER, {
            unitId: 'guest-0',
            from: ORIGIN,
            to: S2,
            facing: Facing.South,
            movementType: MovementType.Walk,
            mpUsed: 1,
            heatGenerated: 0,
            path,
          }),
          session,
          authority,
        );
        expect(res).toMatchObject({
          ok: false,
          reason: 'unsupported-intent',
        });
      }

      // 1 hex Walk into Light Woods: 2 MP, 1 hex moved (NOT 2!).
      const woodsWalk = translateIntentToEvents(
        buildDeclareMovementIntent(GUEST_PEER, {
          unitId: 'guest-0',
          from: ORIGIN,
          to: S1,
          facing: Facing.South,
          movementType: MovementType.Walk,
          mpUsed: 99, // spoofed client price ignored
          heatGenerated: 99,
          path: [ORIGIN, S1],
        }),
        session,
        authority,
      );
      expect(woodsWalk.ok).toBe(true);
      if (!woodsWalk.ok) return;
      expect(woodsWalk.events.map((e) => e.type)).toEqual([
        GameEventType.MovementDeclared,
        GameEventType.MovementLocked,
      ]);
      const declared = woodsWalk.events[0].payload as IMovementDeclaredPayload;
      expect(declared).toMatchObject({
        mpUsed: 2,
        heatGenerated: 1,
        hexesMoved: 1,
        path: [ORIGIN, S1],
      });

      // Parity with applyInteractiveSessionMovement:
      const expected = applyInteractiveSessionMovement({
        session,
        grid: woodsGrid,
        movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
        unitId: 'guest-0',
        to: S1,
        facing: Facing.South,
        movementType: MovementType.Walk,
        path: [ORIGIN, S1],
      });
      const expectedDeclared = expected.events[session.events.length]
        .payload as IMovementDeclaredPayload;
      expect(declared).toEqual(expectedDeclared);

      // Folded state preserves exact hexesMovedThisTurn and locks the unit.
      const afterMove = woodsWalk.events.reduce(appendEvent, session);
      expect(afterMove.currentState.units['guest-0'].hexesMovedThisTurn).toBe(
        1,
      );
      expect(afterMove.currentState.units['guest-0'].lockState).toBe(
        LockState.Locked,
      );

      // In-place 180° Walk turn: 3 MP, 0 hexes moved (NOT 3!).
      const turnInPlace = translateIntentToEvents(
        buildDeclareMovementIntent(GUEST_PEER, {
          unitId: 'guest-0',
          from: ORIGIN,
          to: ORIGIN,
          facing: Facing.North,
          movementType: MovementType.Walk,
          mpUsed: 0,
          heatGenerated: 0,
          path: [ORIGIN],
        }),
        session,
        authority,
      );
      expect(turnInPlace.ok).toBe(true);
      if (!turnInPlace.ok) return;
      expect(
        turnInPlace.events[0].payload as IMovementDeclaredPayload,
      ).toMatchObject({
        mpUsed: 3,
        heatGenerated: 1,
        hexesMoved: 0,
      });
      const afterTurn = turnInPlace.events.reduce(appendEvent, session);
      expect(afterTurn.currentState.units['guest-0'].hexesMovedThisTurn).toBe(
        0,
      );
      expect(afterTurn.currentState.units['guest-0'].lockState).toBe(
        LockState.Locked,
      );

      // Second movement declaration for already-locked unit must be rejected.
      const secondMove = translateIntentToEvents(
        buildDeclareMovementIntent(GUEST_PEER, {
          unitId: 'guest-0',
          from: S1,
          to: S2,
          facing: Facing.South,
          movementType: MovementType.Walk,
          mpUsed: 1,
          heatGenerated: 1,
        }),
        afterMove,
        authority,
      );
      expect(secondMove).toMatchObject({
        ok: false,
        reason: 'unsupported-intent',
      });
    });
  });

  describe('prone stand-up PSR enforcement, exact dice count & no uncontrolled randomness', () => {
    it('resolves prone Walk stand-up PSR pass and fail using authoritative diceRoller with exact 1x2d6 dice count and zero Math.random()', () => {
      const randomSpy = jest.spyOn(Math, 'random').mockImplementation(() => {
        throw new Error('Math.random must never be called during P2P movement');
      });

      try {
        const waterGrid = makeGrid(8, [
          {
            coord: S1,
            terrain: JSON.stringify([{ type: TerrainType.Water, level: 1 }]),
          },
        ]);
        const proneSession = movementSession({
          placements: {
            'guest-0': { position: ORIGIN, facing: Facing.North, prone: true },
          },
        });

        // 1. Passing stand-up PSR (2d6 = 8 >= TN 5): consumes 1 roll, stands, moves to S1 (water PSR rolled on entry), locks.
        const passDice = countingDiceRoller(4, 4);
        const passed = translateIntentToEvents(
          buildDeclareMovementIntent(GUEST_PEER, {
            unitId: 'guest-0',
            from: ORIGIN,
            to: S1,
            facing: Facing.South,
            movementType: MovementType.Walk,
            mpUsed: 1, // forged; authoritative = 2 (stand) + 0 (free turn) + 2 (water level 1) = 4 MP
            heatGenerated: 0,
            path: [ORIGIN, S1],
          }),
          proneSession,
          {
            grid: waterGrid,
            movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
            diceRoller: passDice.roller,
          },
        );
        // One pair for the stand-up, then one per die for the water met on the way.
        expect(passDice.count()).toBe(3);
        expect(passed.ok).toBe(true);
        if (!passed.ok) return;
        expect(passed.events.map((e) => e.type)).toEqual([
          GameEventType.PSRTriggered,
          GameEventType.PSRResolved,
          GameEventType.UnitStood,
          GameEventType.MovementDeclared,
          GameEventType.PSRTriggered,
          GameEventType.PSRResolved,
          GameEventType.MovementLocked,
        ]);
        expect(passed.events[0].payload as IPSRTriggeredPayload).toMatchObject({
          reasonCode: PSRTrigger.StandingUp,
        });
        expect(passed.events[1].payload as IPSRResolvedPayload).toMatchObject({
          passed: true,
          roll: 8,
          targetNumber: 5,
        });
        expect(
          passed.events[3].payload as IMovementDeclaredPayload,
        ).toMatchObject({
          to: S1,
          facing: Facing.South,
          mpUsed: 4,
          heatGenerated: 1,
          hexesMoved: 1,
          standUpAttempt: true,
          standUpSucceeded: true,
        });
        const afterPass = passed.events.reduce(appendEvent, proneSession);
        expect(afterPass.currentState.units['guest-0'].prone).toBe(false);
        expect(afterPass.currentState.units['guest-0'].position).toEqual(S1);
        expect(afterPass.currentState.units['guest-0'].lockState).toBe(
          LockState.Locked,
        );

        // 2. Failing stand-up PSR (2d6 = 3 < TN 5): consumes 1 roll, stays prone at ORIGIN with original facing, skips water PSR, locks.
        const failDice = countingDiceRoller(1, 2);
        const failed = translateIntentToEvents(
          buildDeclareMovementIntent(GUEST_PEER, {
            unitId: 'guest-0',
            from: ORIGIN,
            to: S1,
            facing: Facing.South,
            movementType: MovementType.Walk,
            mpUsed: 1,
            heatGenerated: 0,
            path: [ORIGIN, S1],
          }),
          proneSession,
          {
            grid: waterGrid,
            movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
            diceRoller: failDice.roller,
          },
        );
        expect(failed.ok).toBe(true);
        if (!failed.ok) return;
        expect(failed.events.map((e) => e.type)).toEqual([
          GameEventType.PSRTriggered,
          GameEventType.PSRResolved,
          GameEventType.MovementDeclared,
          GameEventType.UnitFell,
          GameEventType.DamageApplied,
          GameEventType.PilotHit,
          GameEventType.MovementLocked,
        ]);
        expect(failed.events[1].payload as IPSRResolvedPayload).toMatchObject({
          passed: false,
          roll: 3,
          targetNumber: 5,
        });
        expect(
          failed.events[2].payload as IMovementDeclaredPayload,
        ).toMatchObject({
          from: ORIGIN,
          to: ORIGIN,
          facing: Facing.North,
          mpUsed: 2,
          path: [ORIGIN],
          standUpAttempt: true,
          standUpSucceeded: false,
        });
        const afterFail = failed.events.reduce(appendEvent, proneSession);
        expect(afterFail.currentState.units['guest-0'].prone).toBe(true);
        expect(afterFail.currentState.units['guest-0'].position).toEqual(
          ORIGIN,
        );
        expect(afterFail.currentState.units['guest-0'].facing).toBe(
          Facing.North,
        );
        expect(afterFail.currentState.units['guest-0'].lockState).toBe(
          LockState.Locked,
        );

        // 3. Invalid prone move (destination occupied) consumes 0 dice and emits no events.
        const occupiedDice = countingDiceRoller(6, 6);
        const proneOccupiedSession = movementSession({
          placements: {
            'guest-0': { position: ORIGIN, facing: Facing.South, prone: true },
            'host-0': { position: S1, facing: Facing.North },
          },
        });
        const rejectedOccupied = translateIntentToEvents(
          buildDeclareMovementIntent(GUEST_PEER, {
            unitId: 'guest-0',
            from: ORIGIN,
            to: S1,
            facing: Facing.South,
            movementType: MovementType.Walk,
            mpUsed: 3,
            heatGenerated: 1,
          }),
          proneOccupiedSession,
          {
            grid: makeGrid(8),
            movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
            diceRoller: occupiedDice.roller,
          },
        );
        expect(occupiedDice.count()).toBe(0);
        expect(rejectedOccupied).toMatchObject({
          ok: false,
          reason: 'unsupported-intent',
        });
      } finally {
        randomSpy.mockRestore();
      }
    });

    it('resolves impossible stand-up (destroyed gyro) and automatic quad stand-up with 0 dice', () => {
      const randomSpy = jest.spyOn(Math, 'random').mockImplementation(() => {
        throw new Error('Math.random must never be called');
      });
      try {
        const cleanGrid = makeGrid(8);
        const zeroDice = countingDiceRoller(6, 6);

        // Destroyed gyro -> impossible stand-up -> automatic failure with 0 dice.
        const destroyedGyroSession = movementSession({
          placements: {
            'guest-0': {
              position: ORIGIN,
              facing: Facing.North,
              prone: true,
              destroyedGyro: true,
            },
          },
        });
        const impossible = translateIntentToEvents(
          buildDeclareMovementIntent(GUEST_PEER, {
            unitId: 'guest-0',
            from: ORIGIN,
            to: S1,
            facing: Facing.South,
            movementType: MovementType.Walk,
            mpUsed: 3,
            heatGenerated: 1,
          }),
          destroyedGyroSession,
          {
            grid: cleanGrid,
            movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
            diceRoller: zeroDice.roller,
          },
        );
        expect(zeroDice.count()).toBe(0);
        expect(impossible.ok).toBe(true);
        if (!impossible.ok) return;
        expect(impossible.events.map((e) => e.type)).toEqual([
          GameEventType.PSRTriggered,
          GameEventType.PSRResolved,
          GameEventType.MovementDeclared,
          GameEventType.MovementLocked,
        ]);
        expect(
          impossible.events[1].payload as IPSRResolvedPayload,
        ).toMatchObject({
          automaticFailure: true,
          passed: false,
        });
        expect(
          impossible.events[2].payload as IMovementDeclaredPayload,
        ).toMatchObject({
          to: ORIGIN,
          standUpAttempt: true,
          standUpSucceeded: false,
        });

        // Intact Quad Mek -> automatic stand-up success with 0 dice (even without diceRoller).
        const quadSession = movementSession({
          guestUnitOverrides: { isQuad: true },
          placements: {
            'guest-0': { position: ORIGIN, facing: Facing.North, prone: true },
          },
        });
        const quadCap: IMovementCapability = {
          walkMP: 4,
          runMP: 6,
          jumpMP: 0,
          mekLegProfile: 'quad',
          standUpCapability: { standUpLegProfile: 'quad' },
        };
        const autoQuad = translateIntentToEvents(
          buildDeclareMovementIntent(GUEST_PEER, {
            unitId: 'guest-0',
            from: ORIGIN,
            to: S1,
            facing: Facing.South,
            movementType: MovementType.Walk,
            mpUsed: 3,
            heatGenerated: 1,
          }),
          quadSession,
          {
            grid: cleanGrid,
            movementByUnit: new Map([['guest-0', quadCap]]),
          },
        );
        expect(autoQuad.ok).toBe(true);
        if (!autoQuad.ok) return;
        expect(autoQuad.events.map((e) => e.type)).toEqual([
          GameEventType.UnitStood,
          GameEventType.MovementDeclared,
          GameEventType.MovementLocked,
        ]);
      } finally {
        randomSpy.mockRestore();
      }
    });

    it('routes prone moves without authority.diceRoller to a host-owned applyMovement command, rejects explicitly if host router lacks it, and never rolls Math.random()', () => {
      const randomSpy = jest.spyOn(Math, 'random').mockImplementation(() => {
        throw new Error('Math.random must never be called');
      });
      try {
        const cleanGrid = makeGrid(8);
        const proneSession = movementSession({
          placements: {
            'guest-0': { position: ORIGIN, facing: Facing.North, prone: true },
          },
        });
        const intent = buildDeclareMovementIntent(GUEST_PEER, {
          unitId: 'guest-0',
          from: ORIGIN,
          to: S2,
          facing: Facing.South,
          movementType: MovementType.Walk,
          mpUsed: 4,
          heatGenerated: 1,
          path: [ORIGIN, S1, S2],
        });

        // 1. Pure translation without diceRoller returns host command (never rolls dice!).
        const translated = translateIntentToEvents(intent, proneSession, {
          grid: cleanGrid,
          movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
        });
        expect(translated).toEqual({
          ok: true,
          events: [],
          command: {
            kind: 'applyMovement',
            unitId: 'guest-0',
            to: S2,
            facing: Facing.South,
            movementType: MovementType.Walk,
            path: [ORIGIN, S1, S2],
          },
        });

        // 2. Host router WITHOUT applyMovement callback rejects explicitly (no silent drop).
        const rejections: Array<{ reason: string; detail?: string }> = [];
        const appended: IGameEvent[] = [];
        const routerWithoutMoveCmd = createHostIntentRouter({
          getSession: () => proneSession,
          getTranslationAuthority: () => ({
            grid: cleanGrid,
            movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
          }),
          appendEvent: (event) => appended.push(event),
          concede: () => undefined,
          stand: () => undefined,
          goProne: () => undefined,
          changeAltitude: () => undefined,
          activateMovementEnhancement: () => undefined,
          advancePhase: () => undefined,
          broadcastRejection: (r) =>
            rejections.push({ reason: String(r.reason), detail: r.detail }),
        });
        const rejectedResult = routerWithoutMoveCmd.handleIntent(intent);
        expect(rejectedResult).toMatchObject({
          outcome: 'rejected',
          reason: 'unsupported-intent',
        });
        expect(appended).toEqual([]);
        expect(rejections).toHaveLength(1);

        // 3. Host router WITH applyMovement callback routes cleanly to host command.
        const moveCommands: unknown[] = [];
        const routerWithMoveCmd = createHostIntentRouter({
          getSession: () => proneSession,
          getTranslationAuthority: () => ({
            grid: cleanGrid,
            movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
          }),
          appendEvent: (event) => appended.push(event),
          applyMovement: (cmd) => moveCommands.push(cmd),
          concede: () => undefined,
          stand: () => undefined,
          goProne: () => undefined,
          changeAltitude: () => undefined,
          activateMovementEnhancement: () => undefined,
          advancePhase: () => undefined,
          broadcastRejection: (r) =>
            rejections.push({ reason: String(r.reason), detail: r.detail }),
        });
        const appliedResult = routerWithMoveCmd.handleIntent(intent);
        expect(appliedResult).toEqual({
          outcome: 'applied',
          events: [],
          command: {
            kind: 'applyMovement',
            unitId: 'guest-0',
            to: S2,
            facing: Facing.South,
            movementType: MovementType.Walk,
            path: [ORIGIN, S1, S2],
          },
        });
        expect(moveCommands).toHaveLength(1);
        expect(appended).toEqual([]);
      } finally {
        randomSpy.mockRestore();
      }
    });
  });

  describe('explicit authority absence, assigned gameplay controls & deprecation posture', () => {
    it('rejects explicitly when host grid or capability authority is missing, enforces side ownership and active status, and preserves P2P command gate + disabled mode posture', () => {
      const session = movementSession();
      const moveIntent = buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: S1,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 1,
        heatGenerated: 1,
      });

      // Missing authority entirely, missing grid, missing unit capability -> explicit rejection.
      expect(translateIntentToEvents(moveIntent, session)).toEqual({
        ok: false,
        reason: 'unsupported-intent',
        detail: 'Host movement authority is unavailable',
      });
      expect(
        translateIntentToEvents(moveIntent, session, {
          movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
        }),
      ).toEqual({
        ok: false,
        reason: 'unsupported-intent',
        detail: 'Host movement authority is unavailable',
      });
      expect(
        translateIntentToEvents(moveIntent, session, {
          grid: makeGrid(8),
          movementByUnit: new Map(),
        }),
      ).toEqual({
        ok: false,
        reason: 'unsupported-intent',
        detail: 'Host movement authority is unavailable',
      });

      // Assigned gameplay controls: rogue peer & host peer trying to command guest unit rejected.
      const authority: IIntentTranslationAuthorityContext = {
        grid: makeGrid(8),
        movementByUnit: new Map([['guest-0', WALK4_RUN6_JUMP4]]),
      };
      expect(
        translateIntentToEvents(
          buildDeclareMovementIntent(ROGUE_PEER, {
            unitId: 'guest-0',
            from: ORIGIN,
            to: S1,
            facing: Facing.South,
            movementType: MovementType.Walk,
            mpUsed: 1,
            heatGenerated: 1,
          }),
          session,
          authority,
        ),
      ).toMatchObject({ ok: false, reason: 'unowned-unit' });
      expect(
        translateIntentToEvents(
          buildDeclareMovementIntent(HOST_PEER, {
            unitId: 'guest-0',
            from: ORIGIN,
            to: S1,
            facing: Facing.South,
            movementType: MovementType.Walk,
            mpUsed: 1,
            heatGenerated: 1,
          }),
          session,
          authority,
        ),
      ).toMatchObject({ ok: false, reason: 'unowned-unit' });

      // Non-active match refuses movement declarations.
      const completedSession = movementSession({ completed: true });
      expect(
        translateIntentToEvents(moveIntent, completedSession, authority),
      ).toMatchObject({
        ok: false,
        reason: 'unsupported-intent',
      });

      // P2P command gate & deprecation posture remain intact.
      expect(modeAvailability.p2p.status).toBe('disabled');
      expect(p2pCommandAvailability('live')).toEqual({ available: true });
      expect(p2pCommandAvailability('hostPending').available).toBe(false);
      expect(p2pCommandAvailability('guestPending').available).toBe(false);
      expect(p2pCommandAvailability('aborted').available).toBe(false);
    });
  });

  describe('end-to-end InteractiveSession prone movement sync & cold recovery', () => {
    it('routes guest prone Walk through InteractiveSession.applyMovement with exact seeded dice count, live mirror convergence, replay stream convergence, and IndexedDB cold recovery without host stamps', async () => {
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
        dbName: 'p2p-move-host-recovery',
        indexedDB,
      });
      const guestLog = new MatchLogStorage({
        dbName: 'p2p-move-guest-recovery',
        indexedDB,
      });
      const hostDoc = new Y.Doc();
      const guestDoc = new Y.Doc();
      linkPeers(hostDoc, guestDoc);

      const matchId = 'p2p-prone-move-recovery';
      const units = makeUnits();
      const config = {
        mapRadius: 7,
        turnLimit: 30,
        victoryConditions: ['destroy_all'],
        optionalRules: [],
        seed: 42,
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

      // Build canonical event-sourced session in Movement phase with guest-0 prone.
      let initial = createGameSession(config, units, sessionOptions);
      initial = startGame(initial, GameSide.Player);
      initial = rollInitiative(initial, GameSide.Player, () => 6);
      initial = advancePhase(initial); // Initiative -> Movement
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
          'Fell before movement',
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
      };
      const adaptedGuest: IAdaptedUnit = {
        ...initial.currentState.units['guest-0'],
        weapons: [],
        walkMP: 4,
        runMP: 6,
        jumpMP: 4,
      };

      const consumedDice: number[] = [];
      const seeded = new SeededD6Roller(42).asD6Roller();
      const source = InteractiveSession.fromHydratedSession(initial, {
        random: new SeededRandom(42),
        d6Roller: () => {
          const die = seeded();
          consumedDice.push(die);
          return die;
        },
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

      let guestMirror = createGameSession(config, units, sessionOptions);
      const unsubscribeGuest = guestChannel.onPeerEvent((event) => {
        if (event.sequence === 0) return;
        guestMirror = appendEvent(guestMirror, event);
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

      try {
        for (const event of source.getSession().events) {
          hostChannel.broadcastEvent(event);
        }

        const beforeIntentCount = source.getSession().events.length;
        guestChannel.broadcastIntent(
          buildDeclareMovementIntent(GUEST_PEER, {
            unitId: 'guest-0',
            from: guestStart.position,
            to: dest,
            facing: Facing.South,
            movementType: MovementType.Walk,
            mpUsed: 1, // spoofed
            heatGenerated: 0,
            path: [guestStart.position, dest],
          }),
        );

        expect(outcomes).toMatchObject([
          { outcome: 'applied', command: { kind: 'applyMovement' } },
        ]);
        // Exactly 1 stand-up PSR roll = 2 d6 dice consumed.
        expect(consumedDice).toHaveLength(2);
        const emitted = source.getSession().events.slice(beforeIntentCount);
        expect(emitted[0].type).toBe(GameEventType.PSRTriggered);
        expect(emitted[1].type).toBe(GameEventType.PSRResolved);
        expect(emitted[emitted.length - 1].type).toBe(
          GameEventType.MovementLocked,
        );
        expect(source.getState().units['guest-0'].lockState).toBe(
          LockState.Locked,
        );

        // Live guest mirror matches host byte-identically.
        expect(JSON.stringify(guestMirror.currentState)).toBe(
          JSON.stringify(source.getState()),
        );
        expect(guestMirror.events.slice(1)).toEqual(
          source.getSession().events.slice(1),
        );

        // Reconnect replay stream converges byte-identically even out-of-order.
        let rebuilt = createGameSession(config, units, sessionOptions);
        const envelopes = createReplayStreamEnvelopes(
          matchId,
          source.getSession().events.slice(1),
          2,
        );
        applyReplayStreamEvents([...envelopes].reverse(), (event) => {
          rebuilt = appendEvent(rebuilt, event);
        });
        expect(JSON.stringify(rebuilt.currentState)).toBe(
          JSON.stringify(source.getState()),
        );

        // Cold recovery from IndexedDB MatchLogStorage on both peers without host stamps.
        await Promise.all([
          hostLog.flushPendingWrites(),
          guestLog.flushPendingWrites(),
        ]);
        for (const storage of [hostLog, guestLog] as const) {
          const stored = await storage.getEventsForMatch(matchId);
          expect(stored).toEqual(source.getSession().events);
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
});
