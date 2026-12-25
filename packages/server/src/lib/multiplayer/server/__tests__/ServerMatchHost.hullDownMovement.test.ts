/**
 * Real-boundary multiplayer tests for optional `hullDownEntryAttempt` on Move intents.
 *
 * Verifies Finding 2 (`defaults-review-28-neon.md`):
 *   - Client `declareMovementIntent` -> `toServerIntent` -> JSON wire frame ->
 *     `bindMultiplayerSocketConnection` (`ClientMessageSchema`) -> `ServerMatchHost.handleIntent`
 *     -> `dispatchToEngine` -> `InteractiveSession.applyMovement` -> authoritative events +
 *     client mirror convergence + `decideCommandBatch` parity + downstream combat TN (v1 defaults).
 *   - Omission semantics & explicit `false` preserve normal non-hull-down movement.
 *   - Strict rejection of malformed/forged wire fields and illegal posture/ownership attempts
 *     with zero client authority.
 *
 * Pinned MegaMek (`48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 *   - `megamek/src/megamek/common/moves/HullDownStep.java:62-97` (standing Mek entry costs 2 MP)
 *   - `megamek/src/megamek/common/units/BipedMek.java:294-302` (`canGoHullDown` leg/gyro checks)
 *   - `megamek/src/megamek/server/totalWarfare/MovePathHandler.java:5124-5128` (server applies `setHullDown(true)`)
 *   - `megamek/src/megamek/common/actions/compute/ComputeTerrainMods.java:287-291` (covered Mek hull-down `+2`)
 * Contract:
 *   - `docs/CAMPAIGN-HOUSE-RULES.md` (v1 defaults: `hullDownCover = 'replace'`)
 */

import { EventEmitter } from 'node:events';

import type { IAdaptedUnit } from '@/engine/types';
import type {
  IAttackDeclaredPayload,
  IGameEvent,
  IGameUnit,
  IMovementDeclaredPayload,
  IMovementInvalidPayload,
} from '@/types/gameplay';
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import { rulesFingerprint } from '@/constants/appVersion';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  declareAttackIntent,
  declareMovementIntent,
  endPhaseIntent,
  toServerIntent,
} from '@/lib/multiplayer/gameIntentMap';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { dispatchToEngine } from '@/lib/multiplayer/server/ServerMatchHostEngineDispatch';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  VehicleLocation,
  type VTOLLocation,
} from '@/types/construction/UnitLocation';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { nowIso } from '@/types/multiplayer/Protocol';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { IMatchSocket } from '../ServerMatchSocketTypes';

import {
  bindMultiplayerSocketConnection,
  type IMatchHostRegistryLike,
} from '../bindMultiplayerSocketConnection';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';
import { buildHostSession } from '../ServerMatchHostBootstrap';
import {
  decideCommandBatch,
  digestCommandPostState,
} from '../ServerMatchHostDecision';
import { quotingHead } from './viewerHead.test-helpers';

const HOST_PLAYER = 'pid_host';
const GUEST_PLAYER = 'pid_guest';
const PLAYER_POS = { q: -2, r: 5 } as const;
const OPP_POS = { q: -2, r: -5 } as const;
const COVER_HEX = { q: -2, r: -4 } as const;

class MockWireSocket extends EventEmitter implements IMatchSocket {
  readonly sent: IServerMessage[] = [];
  readyState = 1;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as IServerMessage);
  }

  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit('close');
  }

  /** An order goes out as a client sends it: quoting the head it was sent. */
  inbound(raw: unknown): void {
    if (typeof raw === 'string') {
      this.emit('message', raw);
      return;
    }
    const message = raw as { readonly kind?: string };
    this.emit(
      'message',
      JSON.stringify(
        message.kind === 'Intent'
          ? quotingHead(message as IIntent, this.sent)
          : message,
      ),
    );
  }
}

const quietLogger = {
  error: jest.fn(),
  log: jest.fn(),
  warn: jest.fn(),
};

async function flushSocketQueue(): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}

function makeMech(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
  facing: Facing,
  overrides: Partial<IAdaptedUnit> = {},
): IAdaptedUnit {
  return {
    id,
    side,
    position,
    facing,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 9,
      center_torso: 31,
      left_torso: 22,
      right_torso: 22,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
    structure: {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
      left_leg: 14,
      right_leg: 14,
    },
    startingInternalStructure: {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
      left_leg: 14,
      right_leg: 14,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    hasRetreated: false,
    hasEjected: false,
    lockState: LockState.Pending,
    weapons: [
      {
        id: `${id}-erll`,
        name: 'ER Large Laser',
        damage: 8,
        heat: 12,
        minRange: 0,
        shortRange: 12,
        mediumRange: 18,
        longRange: 24,
        location: 'center_torso',
      },
    ],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
    heatSinks: 10,
    heatSinkType: 'single',
    tonnage: 75,
    movementMode: 'walk',
    unitType: UnitType.BATTLEMECH,
    ...overrides,
  } as unknown as IAdaptedUnit;
}

function makeGameUnit(
  id: string,
  side: GameSide,
  unitType: UnitType = UnitType.BATTLEMECH,
): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
    unitType,
  };
}

function makeCoverGrid() {
  const grid = createMinimalGrid(8);
  const key = `${COVER_HEX.q},${COVER_HEX.r}`;
  const coverHex = grid.hexes.get(key);
  if (coverHex) {
    grid.hexes.set(key, { ...coverHex, elevation: 1 });
  }
  return grid;
}

const cleanupFns: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanupFns.length > 0) {
    const fn = cleanupFns.pop();
    if (fn) await fn();
  }
});

async function setupCoverMatch(options: {
  readonly matchId: string;
  readonly opponentUnit?: IAdaptedUnit;
  readonly opponentUnitType?: UnitType;
}) {
  const { matchId } = options;
  const store = new InMemoryMatchStore({ quiet: true });
  const now = new Date().toISOString();
  const seats = defaultSeats('1v1').map((seat) => {
    if (seat.slotId === 'alpha-1') {
      return {
        ...seat,
        occupant: { playerId: HOST_PLAYER, displayName: 'Host' },
        ready: true,
      };
    }
    if (seat.slotId === 'bravo-1') {
      return {
        ...seat,
        occupant: { playerId: GUEST_PLAYER, displayName: 'Guest' },
        ready: true,
      };
    }
    return seat;
  });
  await store.createMatch({
    matchId,
    hostPlayerId: HOST_PLAYER,
    playerIds: [HOST_PLAYER, GUEST_PLAYER],
    sideAssignments: [
      { playerId: HOST_PLAYER, side: 'player' },
      { playerId: GUEST_PLAYER, side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 8, turnLimit: 5, fogOfWar: false, optionalRules: [] },
    layout: '1v1',
    seats,
  });

  const playerMech = makeMech(
    'player-1',
    GameSide.Player,
    PLAYER_POS,
    Facing.North,
  );
  const opponentUnit =
    options.opponentUnit ??
    makeMech('opp-1', GameSide.Opponent, OPP_POS, Facing.South);

  const host = ServerMatchHost.create(matchId, store, {
    mapRadius: 8,
    turnLimit: 5,
    random: new SeededRandom(42),
    diceSeed: 42,
    grid: makeCoverGrid(),
    playerUnits: [playerMech],
    opponentUnits: [opponentUnit],
    gameUnits: [
      makeGameUnit('player-1', GameSide.Player, UnitType.BATTLEMECH),
      makeGameUnit(
        'opp-1',
        GameSide.Opponent,
        options.opponentUnitType ?? UnitType.BATTLEMECH,
      ),
    ],
  });

  await flushSocketQueue();

  const registry: IMatchHostRegistryLike = {
    getOrCreate: jest.fn().mockResolvedValue(host),
  };

  const hostSocket = new MockWireSocket();
  const guestSocket = new MockWireSocket();

  cleanupFns.push(async () => {
    hostSocket.close();
    guestSocket.close();
    await host.closeMatch();
  });

  const boundHost = await bindMultiplayerSocketConnection({
    socket: hostSocket,
    registry,
    matchId,
    verifiedPlayerId: HOST_PLAYER,
    logger: quietLogger,
  });
  const boundGuest = await bindMultiplayerSocketConnection({
    socket: guestSocket,
    registry,
    matchId,
    verifiedPlayerId: GUEST_PLAYER,
    logger: quietLogger,
  });
  expect(boundHost).not.toBeNull();
  expect(boundGuest).not.toBeNull();

  hostSocket.inbound({
    kind: 'SessionJoin',
    matchId,
    ts: nowIso(),
    playerId: HOST_PLAYER,
    token: 'tok-host',
    replayFidelityReaderMaxVersion: REPLAY_FIDELITY_READER_MAX_VERSION,
    rulesFingerprint: rulesFingerprint(),
  });
  guestSocket.inbound({
    kind: 'SessionJoin',
    matchId,
    ts: nowIso(),
    playerId: GUEST_PLAYER,
    token: 'tok-guest',
    replayFidelityReaderMaxVersion: REPLAY_FIDELITY_READER_MAX_VERSION,
    rulesFingerprint: rulesFingerprint(),
  });
  await flushSocketQueue();

  expect(hostSocket.readyState).toBe(1);
  expect(guestSocket.readyState).toBe(1);

  // Advance from Initiative into Movement phase so movement intents are legal.
  if (host.getSessionForTests().currentState.phase === GamePhase.Initiative) {
    hostSocket.inbound({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: HOST_PLAYER,
      intent: { kind: 'AdvancePhase' },
      intentId: `${matchId}-advance-init`,
    });
    await flushSocketQueue();
  }

  expect(host.getSessionForTests().currentState.phase).toBe(GamePhase.Movement);

  return { host, store, hostSocket, guestSocket, matchId };
}

function stampWireSequence(
  event: unknown,
  deliverySequence: number | undefined,
): IGameEvent {
  if (
    typeof deliverySequence === 'number' &&
    typeof event === 'object' &&
    event !== null &&
    typeof (event as { sequence?: unknown }).sequence !== 'number'
  ) {
    return {
      ...(event as Record<string, unknown>),
      sequence: deliverySequence,
    } as unknown as IGameEvent;
  }
  return event as IGameEvent;
}

function collectSocketGameEvents(socket: MockWireSocket): IGameEvent[] {
  const events: IGameEvent[] = [];
  for (const frame of socket.sent) {
    if (frame.kind === 'ReplayChunk') {
      frame.events.forEach((evt, index) => {
        events.push(stampWireSequence(evt, frame.deliverySequences?.[index]));
      });
    } else if (frame.kind === 'Event') {
      events.push(stampWireSequence(frame.event, frame.deliverySequence));
    }
  }
  return events;
}

describe('ServerMatchHost multiplayer hullDownEntryAttempt boundary', () => {
  it('routes legitimate hullDownEntryAttempt: true through wire schema, socket, dispatch, mirror, and yields v1 TN 6 with elevation cover', async () => {
    const { host, hostSocket, guestSocket, matchId } = await setupCoverMatch({
      matchId: 'mp-hull-down-ok',
    });

    const moveWire = toServerIntent(
      declareMovementIntent(GUEST_PLAYER, {
        unitId: 'opp-1',
        to: OPP_POS,
        facing: Facing.South,
        movementType: 'walk',
        hullDownEntryAttempt: true,
      }),
    );
    expect(moveWire).toEqual({
      kind: 'Move',
      unitId: 'opp-1',
      to: OPP_POS,
      facing: Facing.South,
      movementType: 'walk',
      hullDownEntryAttempt: true,
    });

    guestSocket.inbound({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: GUEST_PLAYER,
      intent: moveWire,
      intentId: 'intent-opp-hulldown',
    });
    await flushSocketQueue();

    const serverAfterMove = host.getSessionForTests();
    expect(serverAfterMove.currentState.units['opp-1']?.hullDown).toBe(true);
    expect(serverAfterMove.currentState.units['opp-1']?.prone).toBe(false);

    const moveDeclared = serverAfterMove.events.find(
      (evt) =>
        evt.type === GameEventType.MovementDeclared &&
        (evt.payload as IMovementDeclaredPayload).unitId === 'opp-1',
    );
    expect(moveDeclared).toBeDefined();
    expect(
      (moveDeclared!.payload as IMovementDeclaredPayload).hullDownEntryAttempt,
    ).toBe(true);
    expect((moveDeclared!.payload as IMovementDeclaredPayload).mpUsed).toBe(2);

    // Client mirror for the acting player converges immediately; opponent does not see sealed movement until reveal.
    const guestMirrorBeforeReveal = buildMirrorSession(
      collectSocketGameEvents(guestSocket),
    );
    expect(guestMirrorBeforeReveal?.currentState.units['opp-1']?.hullDown).toBe(
      true,
    );
    expect(guestMirrorBeforeReveal?.currentState.units['opp-1']?.prone).toBe(
      false,
    );
    const hostMirrorBeforeReveal = buildMirrorSession(
      collectSocketGameEvents(hostSocket),
    );
    expect(
      hostMirrorBeforeReveal?.currentState.units['opp-1']?.hullDown ?? false,
    ).toBe(false);

    // Complete movement phase and declare weapon attack against the covered hull-down target.
    hostSocket.inbound({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: HOST_PLAYER,
      intent: toServerIntent(
        declareMovementIntent(HOST_PLAYER, {
          unitId: 'player-1',
          to: PLAYER_POS,
          facing: Facing.North,
          movementType: 'stationary',
        }),
      ),
      intentId: 'intent-p1-stay',
    });
    await flushSocketQueue();

    if (host.getSessionForTests().currentState.phase === GamePhase.Movement) {
      hostSocket.inbound({
        kind: 'Intent',
        matchId,
        ts: nowIso(),
        playerId: HOST_PLAYER,
        intent: toServerIntent(endPhaseIntent(HOST_PLAYER)),
        intentId: 'intent-end-move',
      });
      await flushSocketQueue();
    }

    expect(host.getSessionForTests().currentState.phase).toBe(
      GamePhase.WeaponAttack,
    );

    // Once movements are revealed, the opponent's mirror also converges to hullDown === true.
    const hostMirrorAfterReveal = buildMirrorSession(
      collectSocketGameEvents(hostSocket),
    );
    expect(hostMirrorAfterReveal?.currentState.units['opp-1']?.hullDown).toBe(
      true,
    );

    hostSocket.inbound({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: HOST_PLAYER,
      intent: toServerIntent(
        declareAttackIntent(HOST_PLAYER, {
          attackerId: 'player-1',
          targetId: 'opp-1',
          weaponIds: ['player-1-erll'],
        }),
      ),
      intentId: 'intent-p1-fire',
    });
    await flushSocketQueue();

    const attackEvent = host
      .getSessionForTests()
      .events.find((evt) => evt.type === GameEventType.AttackDeclared);
    expect(attackEvent).toBeDefined();
    const attackPayload = attackEvent!.payload as IAttackDeclaredPayload;
    expect(attackPayload.toHitNumber).toBe(6);
    expect(attackPayload.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Hull-Down', value: 2 }),
      ]),
    );
    expect(
      attackPayload.modifiers.some((mod) => mod.name === 'Partial Cover'),
    ).toBe(false);
  });

  it('preserves omission and explicit false semantics (non-hull-down move -> Partial Cover +1, TN 5)', async () => {
    for (const flag of [undefined, false] as const) {
      const { host, hostSocket, guestSocket, matchId } = await setupCoverMatch({
        matchId: `mp-hull-down-${String(flag)}`,
      });

      const moveWire = toServerIntent(
        declareMovementIntent(GUEST_PLAYER, {
          unitId: 'opp-1',
          to: OPP_POS,
          facing: Facing.South,
          movementType: 'stationary',
          ...(flag !== undefined ? { hullDownEntryAttempt: flag } : {}),
        }),
      );
      expect(moveWire).not.toBeNull();
      if (flag === undefined) {
        expect('hullDownEntryAttempt' in moveWire!).toBe(false);
      } else {
        expect(moveWire).toMatchObject({ hullDownEntryAttempt: false });
      }

      guestSocket.inbound({
        kind: 'Intent',
        matchId,
        ts: nowIso(),
        playerId: GUEST_PLAYER,
        intent: moveWire,
        intentId: `intent-opp-${String(flag)}`,
      });
      await flushSocketQueue();

      expect(
        host.getSessionForTests().currentState.units['opp-1']?.hullDown ??
          false,
      ).toBe(false);
      const moveDeclared = host
        .getSessionForTests()
        .events.find(
          (evt) =>
            evt.type === GameEventType.MovementDeclared &&
            (evt.payload as IMovementDeclaredPayload).unitId === 'opp-1',
        );
      expect(moveDeclared).toBeDefined();
      expect(
        'hullDownEntryAttempt' in
          (moveDeclared!.payload as Record<string, unknown>),
      ).toBe(false);

      hostSocket.inbound({
        kind: 'Intent',
        matchId,
        ts: nowIso(),
        playerId: HOST_PLAYER,
        intent: toServerIntent(
          declareMovementIntent(HOST_PLAYER, {
            unitId: 'player-1',
            to: PLAYER_POS,
            facing: Facing.North,
            movementType: 'stationary',
          }),
        ),
        intentId: `intent-p1-stay-${String(flag)}`,
      });
      await flushSocketQueue();

      if (host.getSessionForTests().currentState.phase === GamePhase.Movement) {
        hostSocket.inbound({
          kind: 'Intent',
          matchId,
          ts: nowIso(),
          playerId: HOST_PLAYER,
          intent: toServerIntent(endPhaseIntent(HOST_PLAYER)),
          intentId: `intent-end-move-${String(flag)}`,
        });
        await flushSocketQueue();
      }

      hostSocket.inbound({
        kind: 'Intent',
        matchId,
        ts: nowIso(),
        playerId: HOST_PLAYER,
        intent: toServerIntent(
          declareAttackIntent(HOST_PLAYER, {
            attackerId: 'player-1',
            targetId: 'opp-1',
            weaponIds: ['player-1-erll'],
          }),
        ),
        intentId: `intent-p1-fire-${String(flag)}`,
      });
      await flushSocketQueue();

      const attackEvent = host
        .getSessionForTests()
        .events.find((evt) => evt.type === GameEventType.AttackDeclared);
      expect(attackEvent).toBeDefined();
      const attackPayload = attackEvent!.payload as IAttackDeclaredPayload;
      expect(attackPayload.toHitNumber).toBe(5);
      expect(attackPayload.modifiers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Partial Cover', value: 1 }),
        ]),
      );
      expect(
        attackPayload.modifiers.some((mod) => mod.name === 'Hull-Down'),
      ).toBe(false);
    }
  });

  it('strictly rejects malformed hullDownEntryAttempt and forbids client authority over raw socket', async () => {
    const { host, hostSocket, guestSocket, matchId } = await setupCoverMatch({
      matchId: 'mp-hull-down-forged',
    });
    const eventsBefore = host.getSessionForTests().events.length;

    // 1. Non-boolean hullDownEntryAttempt rejected with BAD_ENVELOPE, zero events appended.
    for (const invalidFlag of ['true', 1, null]) {
      const sentBefore = guestSocket.sent.length;
      guestSocket.inbound({
        kind: 'Intent',
        matchId,
        ts: nowIso(),
        playerId: GUEST_PLAYER,
        intent: {
          kind: 'Move',
          unitId: 'opp-1',
          to: OPP_POS,
          facing: Facing.South,
          movementType: 'walk',
          hullDownEntryAttempt: invalidFlag,
        },
        intentId: `bad-flag-${String(invalidFlag)}`,
      });
      await flushSocketQueue();

      const received = guestSocket.sent.slice(sentBefore);
      expect(received).toEqual([
        expect.objectContaining({
          kind: 'Error',
          code: 'BAD_ENVELOPE',
          reason: 'Invalid message.',
        }),
      ]);
      expect(host.getSessionForTests().events.length).toBe(eventsBefore);
      expect(
        host.getSessionForTests().currentState.units['opp-1']?.hullDown ??
          false,
      ).toBe(false);
    }

    // 2. Forbidden dice smuggling alongside hullDownEntryAttempt is refused at the raw socket door.
    const diceSentBefore = guestSocket.sent.length;
    guestSocket.inbound({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: GUEST_PLAYER,
      intent: {
        kind: 'Move',
        unitId: 'opp-1',
        to: OPP_POS,
        facing: Facing.South,
        movementType: 'walk',
        hullDownEntryAttempt: true,
        roll: 12,
      },
      intentId: 'smuggled-roll',
    });
    await flushSocketQueue();
    expect(
      guestSocket.sent
        .slice(diceSentBefore)
        .filter((msg) => msg.kind === 'Error'),
    ).toEqual([
      expect.objectContaining({
        kind: 'Error',
        code: 'INVALID_INTENT',
      }),
    ]);
    expect(host.getSessionForTests().events.length).toBe(eventsBefore);

    // 3. Foreign unit ownership: host cannot force opponent's mech hull-down.
    const hostSentBefore = hostSocket.sent.length;
    hostSocket.inbound({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: HOST_PLAYER,
      intent: {
        kind: 'Move',
        unitId: 'opp-1',
        to: OPP_POS,
        facing: Facing.South,
        movementType: 'walk',
        hullDownEntryAttempt: true,
      },
      intentId: 'foreign-hull-down',
    });
    await flushSocketQueue();
    expect(
      hostSocket.sent
        .slice(hostSentBefore)
        .filter((msg) => msg.kind === 'Error'),
    ).toEqual([
      expect.objectContaining({
        kind: 'Error',
        code: 'INVALID_INTENT',
      }),
    ]);
    expect(host.getSessionForTests().events.length).toBe(eventsBefore);
    expect(
      host.getSessionForTests().currentState.units['opp-1']?.hullDown ?? false,
    ).toBe(false);

    // 4. Forged direct state fields (`hullDown: true`, `mpCost: 0`) without `hullDownEntryAttempt`
    //    are stripped by the wire schema; client cannot grant itself hull-down posture.
    guestSocket.inbound({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: GUEST_PLAYER,
      intent: {
        kind: 'Move',
        unitId: 'opp-1',
        to: OPP_POS,
        facing: Facing.South,
        movementType: 'stationary',
        hullDown: true,
        mpCost: 0,
      },
      intentId: 'forged-state-move',
    });
    await flushSocketQueue();
    expect(
      host.getSessionForTests().currentState.units['opp-1']?.hullDown ?? false,
    ).toBe(false);
  });

  it('rejects illegal hullDownEntryAttempt via authoritative server validation (wrong mode, displaced hex, non-Mek vehicle)', async () => {
    // 1. Illegal movementType ('run') on a BattleMech -> MovementInvalid, hullDown stays false.
    const runMatch = await setupCoverMatch({
      matchId: 'mp-hull-down-run-illegal',
    });
    runMatch.guestSocket.inbound({
      kind: 'Intent',
      matchId: runMatch.matchId,
      ts: nowIso(),
      playerId: GUEST_PLAYER,
      intent: toServerIntent(
        declareMovementIntent(GUEST_PLAYER, {
          unitId: 'opp-1',
          to: OPP_POS,
          facing: Facing.South,
          movementType: 'run',
          hullDownEntryAttempt: true,
        }),
      ),
      intentId: 'illegal-run-hulldown',
    });
    await flushSocketQueue();

    expect(
      runMatch.host.getSessionForTests().currentState.units['opp-1']
        ?.hullDown ?? false,
    ).toBe(false);
    const runInvalid = runMatch.host
      .getSessionForTests()
      .events.find((evt) => evt.type === GameEventType.MovementInvalid);
    expect(runInvalid).toBeDefined();
    expect((runInvalid!.payload as IMovementInvalidPayload).details).toMatch(
      /same-hex walk posture action/i,
    );

    // 2. Displaced destination hex with hullDownEntryAttempt: true -> MovementInvalid, hullDown stays false.
    const moveMatch = await setupCoverMatch({
      matchId: 'mp-hull-down-displaced-illegal',
    });
    moveMatch.guestSocket.inbound({
      kind: 'Intent',
      matchId: moveMatch.matchId,
      ts: nowIso(),
      playerId: GUEST_PLAYER,
      intent: toServerIntent(
        declareMovementIntent(GUEST_PLAYER, {
          unitId: 'opp-1',
          to: COVER_HEX,
          facing: Facing.South,
          movementType: 'walk',
          hullDownEntryAttempt: true,
        }),
      ),
      intentId: 'illegal-displaced-hulldown',
    });
    await flushSocketQueue();

    expect(
      moveMatch.host.getSessionForTests().currentState.units['opp-1']
        ?.hullDown ?? false,
    ).toBe(false);
    const moveInvalid = moveMatch.host
      .getSessionForTests()
      .events.find((evt) => evt.type === GameEventType.MovementInvalid);
    expect(moveInvalid).toBeDefined();
    expect((moveInvalid!.payload as IMovementInvalidPayload).details).toMatch(
      /current hex and facing/i,
    );

    // 3. Non-Mek combat vehicle attempting hullDownEntryAttempt -> MovementInvalid, hullDown stays false.
    const vehicleUnit = makeMech(
      'opp-1',
      GameSide.Opponent,
      OPP_POS,
      Facing.South,
      {
        unitType: UnitType.VEHICLE,
        movementMode: 'tracked',
        vehicleInit: {
          motionType: GroundMotionType.TRACKED,
          originalCruiseMP: 4,
          armor: {
            [VehicleLocation.FRONT]: 30,
            [VehicleLocation.LEFT]: 20,
            [VehicleLocation.RIGHT]: 20,
            [VehicleLocation.REAR]: 15,
            [VehicleLocation.TURRET]: 25,
          } as Partial<Record<VehicleLocation | VTOLLocation, number>>,
          structure: {
            [VehicleLocation.FRONT]: 6,
            [VehicleLocation.LEFT]: 6,
            [VehicleLocation.RIGHT]: 6,
            [VehicleLocation.REAR]: 6,
            [VehicleLocation.TURRET]: 6,
          } as Partial<Record<VehicleLocation | VTOLLocation, number>>,
        },
      },
    );
    const vehicleMatch = await setupCoverMatch({
      matchId: 'mp-hull-down-vehicle-illegal',
      opponentUnit: vehicleUnit,
      opponentUnitType: UnitType.VEHICLE,
    });
    vehicleMatch.guestSocket.inbound({
      kind: 'Intent',
      matchId: vehicleMatch.matchId,
      ts: nowIso(),
      playerId: GUEST_PLAYER,
      intent: toServerIntent(
        declareMovementIntent(GUEST_PLAYER, {
          unitId: 'opp-1',
          to: OPP_POS,
          facing: Facing.South,
          movementType: 'walk',
          hullDownEntryAttempt: true,
        }),
      ),
      intentId: 'illegal-vehicle-hulldown',
    });
    await flushSocketQueue();

    expect(
      vehicleMatch.host.getSessionForTests().currentState.units['opp-1']
        ?.hullDown ?? false,
    ).toBe(false);
    const vehicleInvalid = vehicleMatch.host
      .getSessionForTests()
      .events.find((evt) => evt.type === GameEventType.MovementInvalid);
    expect(vehicleInvalid).toBeDefined();
    expect(
      (vehicleInvalid!.payload as IMovementInvalidPayload).details,
    ).toMatch(/Mek-style movement/i);
  });

  it('keeps decideCommandBatch scratch decision in lockstep with live dispatch for hullDownEntryAttempt', () => {
    const playerUnits = [
      makeMech('player-1', GameSide.Player, PLAYER_POS, Facing.North),
    ];
    const opponentUnits = [
      makeMech('opp-1', GameSide.Opponent, OPP_POS, Facing.South),
    ];
    const { session } = buildHostSession({
      mapRadius: 8,
      turnLimit: 5,
      random: new SeededRandom(42),
      diceSeed: 42,
      grid: makeCoverGrid(),
      playerUnits,
      opponentUnits,
      gameUnits: [
        makeGameUnit('player-1', GameSide.Player, UnitType.BATTLEMECH),
        makeGameUnit('opp-1', GameSide.Opponent, UnitType.BATTLEMECH),
      ],
    });
    if (session.getSession().currentState.phase === GamePhase.Initiative) {
      dispatchToEngine(session, { kind: 'AdvancePhase' });
    }

    const intent = {
      kind: 'Move' as const,
      unitId: 'opp-1',
      to: OPP_POS,
      facing: Facing.South,
      movementType: 'walk',
      hullDownEntryAttempt: true,
    };
    const deps = {
      randomSeed: 42,
      diceSeed: 42,
      playerUnits,
      opponentUnits,
    };

    const decided = decideCommandBatch(session, intent, deps);
    const head = session.getSession().events.length;
    dispatchToEngine(session, intent);
    const applied = session.getSession().events.slice(head);

    expect(applied.map((e) => `${e.sequence}:${e.type}`)).toEqual(
      decided.events.map((e) => `${e.sequence}:${e.type}`),
    );
    expect(digestCommandPostState(session.getSession())).toBe(
      decided.postStateDigest,
    );
    expect(session.getSession().currentState.units['opp-1']?.hullDown).toBe(
      true,
    );
  });
});
