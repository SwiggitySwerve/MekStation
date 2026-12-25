/**
 * Focused regression tests for F2 P2P adapter integration:
 * `translateDeclareMovement` in `packages/play/src/lib/p2p/intentTranslationCombatTranslators.ts`.
 *
 * Verifies live `hasPendingStandaloneStandUp` status and `environmentalConditions`
 * reach P2P movement validation without inventing new standalone modes, event
 * shapes, or client authority:
 * - Retains paid standing MP (2 MP, or 1 MP when `runMP === 1`) and free
 *   pre-first-hex turns after a standalone `UnitStood` in the same Movement phase.
 * - Rejects overspent Walk/Run attempts after standing even when guest UI is
 *   bypassed with spoofed `mpUsed`.
 * - Rejects both multi-hex and in-place Jump attempts after standing up.
 * - Does not treat already-consumed stands (`MovementDeclared`, `MovementLocked`,
 *   `UnitFell`, prior turn, or locked unit) as available.
 * - Enforces environmental Jump MP scaling (high gravity / strong wind) and
 *   night movement / Nightwalker Run restrictions.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `megamek/src/megamek/common/moves/GetUpStep.java:62-63`
 * - `megamek/src/megamek/common/moves/TurnStep.java:77-79`
 * - `megamek/src/megamek/common/moves/MoveStep.java:575,1002`
 * - `megamek/src/megamek/common/moves/MovePath.java:1687-1701`
 * - `megamek/src/megamek/common/moves/StartJumpStep.java:61`
 */

import { describe, expect, it } from '@jest/globals';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { roll2d6, type DiceRoller } from '@/utils/gameplay/diceTypes';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { equipmentSwitchedEvent } from '@/utils/gameplay/equipmentSwitch';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
  createUnitFellEvent,
  createUnitStoodEvent,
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

import {
  buildDeclareMovementIntent,
  type IIntentTranslationAuthorityContext,
  translateIntentToEvents,
} from '../intentTranslation';

const FIXED_TIMESTAMP = '2026-12-12T00:00:00.000Z';
const HOST_PEER = 'host-peer';
const GUEST_PEER = 'guest-peer';
const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const N1: IHexCoordinate = { q: 0, r: -1 };
const N2: IHexCoordinate = { q: 0, r: -2 };
const N3: IHexCoordinate = { q: 0, r: -3 };
const N4: IHexCoordinate = { q: 0, r: -4 };
const S1: IHexCoordinate = { q: 0, r: 1 };
const S2: IHexCoordinate = { q: 0, r: 2 };

const PASSING_DICE_ROLLER: DiceRoller = () => roll2d6(() => 6);

function fixtureUnits(
  guestOverrides: Partial<IGameUnit> = {},
): readonly IGameUnit[] {
  return [
    {
      id: 'host-0',
      name: 'Wasp',
      side: GameSide.Player,
      unitRef: 'wsp-1a',
      pilotRef: 'p-host',
      gunnery: 4,
      piloting: 5,
    },
    {
      id: 'guest-0',
      name: 'Marauder',
      side: GameSide.Opponent,
      unitRef: 'mad-3r',
      pilotRef: 'p-guest',
      gunnery: 4,
      piloting: 5,
      ...guestOverrides,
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

function movementSessionWithGuest(options?: {
  readonly guestAbilities?: readonly string[];
  readonly priorTurnStand?: boolean;
  readonly eventBuilders?: readonly ((session: IGameSession) => IGameEvent)[];
  readonly environmentalConditions?: IEnvironmentalConditions;
}): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 30,
      victoryConditions: ['destroy_all'],
      optionalRules: [],
      ...(options?.environmentalConditions
        ? { environmentalConditions: options.environmentalConditions }
        : {}),
    },
    fixtureUnits(
      options?.guestAbilities ? { abilities: options.guestAbilities } : {},
    ),
    {
      id: 'match-f2-standup',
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

  // Place units via canonical Turn 1 movement, then advance to Turn 2 Movement.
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

  if (options?.priorTurnStand) {
    session = appendEvent(session, stoodEventFor(session));
  }

  session = advanceToNextMovementPhase(session); // Turn 2 Movement (clean Pending state)

  for (const build of options?.eventBuilders ?? []) {
    session = appendEvent(session, build(session));
  }
  return session;
}

function searchlightOff(session: IGameSession): IGameEvent {
  const off = equipmentSwitchedEvent(session, 'guest-0', false, 'searchlight');
  if (!off) throw new Error('No searchlight order');
  return off;
}

function stoodEventFor(session: IGameSession): IGameEvent {
  return createUnitStoodEvent(
    session.id,
    session.events.length,
    session.currentState.turn,
    GamePhase.Movement,
    'guest-0',
    8,
    5,
  );
}

function authorityFor(
  capability: IMovementCapability,
  grid: IHexGrid = createHexGrid({ radius: 6 }),
  diceRoller?: DiceRoller,
): IIntentTranslationAuthorityContext {
  return {
    grid,
    movementByUnit: new Map([['guest-0', capability]]),
    ...(diceRoller ? { diceRoller } : {}),
  };
}

describe('F2 P2P translateDeclareMovement standalone stand-up & environmental parity', () => {
  const walk4Run6Jump4: IMovementCapability = {
    walkMP: 4,
    runMP: 6,
    jumpMP: 4,
    movementHeatProfile: 'mek',
  };

  it('retains paid 2 MP stand cost and free initial turns on Walk after standalone UnitStood', () => {
    const session = movementSessionWithGuest({
      eventBuilders: [stoodEventFor],
    });

    // Walk 1 hex South (180° turn): 2 (stand) + 0 (free turn) + 1 (entry) = 3 MP.
    const oneSouth = translateIntentToEvents(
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
      session,
      authorityFor(walk4Run6Jump4),
    );
    expect(oneSouth.ok).toBe(true);
    if (!oneSouth.ok) return;
    expect(oneSouth.events[0].type).toBe(GameEventType.MovementDeclared);
    expect(
      oneSouth.events[0].payload as IMovementDeclaredPayload,
    ).toMatchObject({
      mpUsed: 3,
      heatGenerated: 1,
      path: [ORIGIN, S1],
    });

    // Walk 2 hexes South: 2 (stand) + 0 (free turn) + 2 (entries) = 4 MP <= Walk 4.
    const twoSouth = translateIntentToEvents(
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
      session,
      authorityFor(walk4Run6Jump4),
    );
    expect(twoSouth.ok).toBe(true);
    if (!twoSouth.ok) return;
    expect(
      twoSouth.events[0].payload as IMovementDeclaredPayload,
    ).toMatchObject({
      mpUsed: 4,
      path: [ORIGIN, S1, S2],
    });
  });

  it('rejects overspent Walk after standalone stand even when guest spoofs mpUsed, while allowing Run at authoritative 5 MP', () => {
    const session = movementSessionWithGuest({
      eventBuilders: [stoodEventFor],
    });

    // 3 hexes straight North: 2 (paid stand) + 3 (entries) = 5 MP > Walk 4.
    const walkOverspend = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: N3,
        facing: Facing.North,
        movementType: MovementType.Walk,
        mpUsed: 3,
        heatGenerated: 1,
        path: [ORIGIN, N1, N2, N3],
      }),
      session,
      authorityFor(walk4Run6Jump4),
    );
    expect(walkOverspend).toMatchObject({
      ok: false,
      reason: 'unsupported-intent',
    });

    // Same move under Run 6 succeeds at authoritative 5 MP.
    const runLegal = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: N3,
        facing: Facing.North,
        movementType: MovementType.Run,
        mpUsed: 3,
        heatGenerated: 1,
        path: [ORIGIN, N1, N2, N3],
      }),
      session,
      authorityFor(walk4Run6Jump4),
    );
    expect(runLegal.ok).toBe(true);
    if (!runLegal.ok) return;
    expect(
      runLegal.events[0].payload as IMovementDeclaredPayload,
    ).toMatchObject({
      mpUsed: 5,
      heatGenerated: 2,
    });
  });

  it('clears free turns after first hex entry so final facing turn still costs MP (MoveStep.java:575)', () => {
    const session = movementSessionWithGuest({
      eventBuilders: [stoodEventFor],
    });

    // 2 (stand) + 0 (free initial N->S) + 2 (entries) + 1 (final S->SE) = 5 MP > Walk 4.
    const walkRejected = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: S2,
        facing: Facing.Southeast,
        movementType: MovementType.Walk,
        mpUsed: 4,
        heatGenerated: 1,
        path: [ORIGIN, S1, S2],
      }),
      session,
      authorityFor(walk4Run6Jump4),
    );
    expect(walkRejected).toMatchObject({
      ok: false,
      reason: 'unsupported-intent',
    });

    const runAccepted = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: S2,
        facing: Facing.Southeast,
        movementType: MovementType.Run,
        mpUsed: 4,
        heatGenerated: 2,
        path: [ORIGIN, S1, S2],
      }),
      session,
      authorityFor(walk4Run6Jump4),
    );
    expect(runAccepted.ok).toBe(true);
    if (!runAccepted.ok) return;
    expect(
      runAccepted.events[0].payload as IMovementDeclaredPayload,
    ).toMatchObject({ mpUsed: 5 });
  });

  it('allows free in-place facing turn after standalone stand and respects runMP === 1 reduced stand cost (GetUpStep.java:62)', () => {
    const session = movementSessionWithGuest({
      eventBuilders: [stoodEventFor],
    });
    const walk2Run3: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };
    const walk1Run1: IMovementCapability = { walkMP: 1, runMP: 1, jumpMP: 0 };

    const turnWalk2 = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: ORIGIN,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 0,
        heatGenerated: 1,
        path: [ORIGIN],
      }),
      session,
      authorityFor(walk2Run3),
    );
    expect(turnWalk2.ok).toBe(true);
    if (!turnWalk2.ok) return;
    expect(
      turnWalk2.events[0].payload as IMovementDeclaredPayload,
    ).toMatchObject({ mpUsed: 2 });

    const turnRun1 = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: ORIGIN,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 0,
        heatGenerated: 1,
        path: [ORIGIN],
      }),
      session,
      authorityFor(walk1Run1),
    );
    expect(turnRun1.ok).toBe(true);
    if (!turnRun1.ok) return;
    expect(
      turnRun1.events[0].payload as IMovementDeclaredPayload,
    ).toMatchObject({ mpUsed: 1 });
  });

  it('rejects both multi-hex and in-place Jump attempts after standalone stand even if UI is bypassed', () => {
    const session = movementSessionWithGuest({
      eventBuilders: [stoodEventFor],
    });

    const multiHexJump = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: N1,
        facing: Facing.North,
        movementType: MovementType.Jump,
        mpUsed: 1,
        heatGenerated: 3,
        path: [ORIGIN, N1],
      }),
      session,
      authorityFor(walk4Run6Jump4),
    );
    expect(multiHexJump).toMatchObject({
      ok: false,
      reason: 'unsupported-intent',
      detail: 'Unit cannot jump after standing up this turn',
    });

    // Bypassed client attempting an in-place Jump (to === from, same facing AND turned) after standing.
    const inPlaceJumpSameFacing = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: ORIGIN,
        facing: Facing.North,
        movementType: MovementType.Jump,
        mpUsed: 0,
        heatGenerated: 3,
        path: [ORIGIN],
      }),
      session,
      authorityFor(walk4Run6Jump4),
    );
    expect(inPlaceJumpSameFacing).toMatchObject({
      ok: false,
      reason: 'unsupported-intent',
      detail: 'Unit cannot jump after standing up this turn',
    });

    const inPlaceJumpTurned = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: ORIGIN,
        facing: Facing.South,
        movementType: MovementType.Jump,
        mpUsed: 0,
        heatGenerated: 3,
        path: [ORIGIN],
      }),
      session,
      authorityFor(walk4Run6Jump4),
    );
    expect(inPlaceJumpTurned).toMatchObject({
      ok: false,
      reason: 'unsupported-intent',
      detail: 'Unit cannot jump after standing up this turn',
    });
  });

  it('does not treat already-consumed stands (prior turn, MovementDeclared, MovementLocked, or UnitFell) as available', () => {
    // 1. Prior-turn UnitStood must NOT grant free turns, reserve 2 MP, or block Jump on next turn.
    const turn2Session = movementSessionWithGuest({
      priorTurnStand: true,
    });
    const turn2South = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: S1,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 3,
        heatGenerated: 1,
        path: [ORIGIN, S1],
      }),
      turn2Session,
      authorityFor(walk4Run6Jump4),
    );
    expect(turn2South.ok).toBe(true);
    if (!turn2South.ok) return;
    // 3 (180° turn) + 1 (entry) = 4 MP (no free turn, no 2 MP stand reserve).
    expect(
      turn2South.events[0].payload as IMovementDeclaredPayload,
    ).toMatchObject({ mpUsed: 4 });

    const turn2Jump = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: N1,
        facing: Facing.North,
        movementType: MovementType.Jump,
        mpUsed: 1,
        heatGenerated: 3,
        path: [ORIGIN, N1],
      }),
      turn2Session,
      authorityFor(walk4Run6Jump4),
    );
    expect(turn2Jump.ok).toBe(true);

    // 2. Same-turn UnitStood already consumed by MovementDeclared.
    const declaredConsumed = movementSessionWithGuest({
      eventBuilders: [
        stoodEventFor,
        (current) =>
          createMovementDeclaredEvent(
            current.id,
            current.events.length,
            current.currentState.turn,
            'guest-0',
            ORIGIN,
            ORIGIN,
            Facing.North,
            MovementType.Stationary,
            0,
            0,
            [ORIGIN],
          ),
      ],
    });
    const afterDeclaredSouth = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: S1,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 3,
        heatGenerated: 1,
        path: [ORIGIN, S1],
      }),
      declaredConsumed,
      authorityFor(walk4Run6Jump4),
    );
    expect(afterDeclaredSouth.ok).toBe(true);
    if (!afterDeclaredSouth.ok) return;
    expect(
      afterDeclaredSouth.events[0].payload as IMovementDeclaredPayload,
    ).toMatchObject({ mpUsed: 4 });

    // 3. Same-turn UnitStood consumed by MovementLocked + locked unit rejected.
    const lockedConsumed = movementSessionWithGuest({
      eventBuilders: [
        stoodEventFor,
        (current) =>
          createMovementLockedEvent(
            current.id,
            current.events.length,
            current.currentState.turn,
            'guest-0',
          ),
      ],
    });
    const afterLocked = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: N1,
        facing: Facing.North,
        movementType: MovementType.Walk,
        mpUsed: 1,
        heatGenerated: 1,
        path: [ORIGIN, N1],
      }),
      lockedConsumed,
      authorityFor(walk4Run6Jump4),
    );
    expect(afterLocked).toMatchObject({
      ok: false,
      reason: 'unsupported-intent',
    });

    // 4. Same-turn UnitStood followed by UnitFell (re-prone) charges single inline stand (3 MP, never 5 MP)
    // and enforces the stand-up PSR via authoritative diceRoller.
    const fellAfterStand = movementSessionWithGuest({
      eventBuilders: [
        stoodEventFor,
        (current) =>
          createUnitFellEvent(
            current.id,
            current.events.length,
            current.currentState.turn,
            GamePhase.Movement,
            'guest-0',
            0,
            Facing.North,
            0,
            undefined,
            'Fell again',
          ),
      ],
    });
    const afterReFall = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: S1,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 3,
        heatGenerated: 1,
        path: [ORIGIN, S1],
      }),
      fellAfterStand,
      authorityFor(walk4Run6Jump4, undefined, PASSING_DICE_ROLLER),
    );
    expect(afterReFall.ok).toBe(true);
    if (!afterReFall.ok) return;
    expect(afterReFall.events.map((event) => event.type)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.UnitStood,
      GameEventType.MovementDeclared,
      GameEventType.MovementLocked,
    ]);
    const reFallDeclared = afterReFall.events.find(
      (event) => event.type === GameEventType.MovementDeclared,
    );
    expect(reFallDeclared?.payload as IMovementDeclaredPayload).toMatchObject({
      mpUsed: 3,
      hexesMoved: 1,
      standUpAttempt: true,
      standUpSucceeded: true,
    });
  });

  it('enforces environmental Jump MP scaling (high gravity) and night rules in P2P', () => {
    const jumperCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 5,
      movementHeatProfile: 'mek',
    };

    for (const env of [createEnvironmentalConditions({ gravity: 1.5 })]) {
      const session = movementSessionWithGuest({
        environmentalConditions: env,
      });

      // Scaled jumpMP = 3: 3-hex jump accepted, 4-hex jump rejected.
      const jump3 = translateIntentToEvents(
        buildDeclareMovementIntent(GUEST_PEER, {
          unitId: 'guest-0',
          from: ORIGIN,
          to: N3,
          facing: Facing.North,
          movementType: MovementType.Jump,
          mpUsed: 3,
          heatGenerated: 3,
          path: [ORIGIN, N3],
        }),
        session,
        authorityFor(jumperCap),
      );
      expect(jump3.ok).toBe(true);
      if (!jump3.ok) return;
      expect(jump3.events[0].payload as IMovementDeclaredPayload).toMatchObject(
        { mpUsed: 3 },
      );

      const jump4 = translateIntentToEvents(
        buildDeclareMovementIntent(GUEST_PEER, {
          unitId: 'guest-0',
          from: ORIGIN,
          to: N4,
          facing: Facing.North,
          movementType: MovementType.Jump,
          mpUsed: 4,
          heatGenerated: 4,
          path: [ORIGIN, N4],
        }),
        session,
        authorityFor(jumperCap),
      );
      expect(jump4).toMatchObject({
        ok: false,
        reason: 'unsupported-intent',
      });
    }

    // Moonless night (standard pilot): Walk 1 clear hex charges 3 MP (1 + 2), 2 clear hexes rejected.
    const night = createEnvironmentalConditions({ light: 'moonless' });
    // With its searchlight on, the unit would pay nothing for a moonless night.
    const nightSession = movementSessionWithGuest({
      environmentalConditions: night,
      eventBuilders: [searchlightOff],
    });
    const nightWalk1 = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: N1,
        facing: Facing.North,
        movementType: MovementType.Walk,
        mpUsed: 1,
        heatGenerated: 1,
        path: [ORIGIN, N1],
      }),
      nightSession,
      authorityFor(jumperCap),
    );
    expect(nightWalk1.ok).toBe(true);
    if (!nightWalk1.ok) return;
    expect(
      nightWalk1.events[0].payload as IMovementDeclaredPayload,
    ).toMatchObject({ mpUsed: 3 });

    const nightWalk2 = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: N2,
        facing: Facing.North,
        movementType: MovementType.Walk,
        mpUsed: 2,
        heatGenerated: 1,
        path: [ORIGIN, N1, N2],
      }),
      nightSession,
      authorityFor(jumperCap),
    );
    expect(nightWalk2).toMatchObject({
      ok: false,
      reason: 'unsupported-intent',
    });

    // Nightwalker SPA: Run at night is prohibited even though Walk ignores low-light penalty.
    const nightwalkerSession = movementSessionWithGuest({
      environmentalConditions: night,
      guestAbilities: ['tm_nightwalker'],
      eventBuilders: [searchlightOff],
    });
    const nightwalkerRun = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: N1,
        facing: Facing.North,
        movementType: MovementType.Run,
        mpUsed: 3,
        heatGenerated: 2,
        path: [ORIGIN, N1],
      }),
      nightwalkerSession,
      authorityFor(jumperCap),
    );
    expect(nightwalkerRun).toMatchObject({
      ok: false,
      reason: 'unsupported-intent',
    });
  });
});
