/**
 * Unit tests for P2P `translateDeclareMovement` ground turn rules and
 * standing-up cost integration.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - Free turns (BA / non-artillery infantry) & `hasJustStood`: `TurnStep.java:76-79`
 * - Tripod consecutive turns: `TurnStep.java:90-96`, `Mek.java:1397-1404`
 * - Standing up sets `hasJustStood`, cleared on moving step:
 *   `GetUpStep.java:63`, `CarefulStandStep.java:67`, `MoveStep.java:575,1002`
 */

import { describe, expect, it } from '@jest/globals';

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';
import { roll2d6, type DiceRoller } from '@/utils/gameplay/diceTypes';
import {
  createDamageAppliedEvent,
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

import {
  buildDeclareMovementIntent,
  type IIntentTranslationAuthorityContext,
  translateIntentToEvents,
} from '../intentTranslation';

const FIXED_TIMESTAMP = '2026-04-30T00:00:00.000Z';
const HOST_PEER = 'host-peer';
const GUEST_PEER = 'guest-peer';
const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const S1: IHexCoordinate = { q: 0, r: 1 };
const S2: IHexCoordinate = { q: 0, r: 2 };
const S3: IHexCoordinate = { q: 0, r: 3 };
const SE1: IHexCoordinate = { q: 1, r: 0 };
const S1_SE: IHexCoordinate = { q: 1, r: 1 };

const PASSING_DICE_ROLLER: DiceRoller = () => roll2d6(() => 6);

function fixtureUnits(
  guestUnitOverrides: Partial<IGameUnit> = {},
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
      name: 'Cicada',
      side: GameSide.Opponent,
      unitRef: 'cda-2a',
      pilotRef: 'p-guest',
      gunnery: 4,
      piloting: 5,
      ...guestUnitOverrides,
    },
  ];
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

function movementSessionWithGuest(
  options: {
    readonly isTripod?: boolean;
    readonly destroyedLocations?: readonly string[];
    readonly prone?: boolean;
    readonly hullDown?: boolean;
  } = {},
): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 30,
      victoryConditions: ['destroy_all'],
      optionalRules: [],
    },
    fixtureUnits(
      options.isTripod !== undefined ? { isTripod: options.isTripod } : {},
    ),
    {
      id: 'match-turn-rules',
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

  // Position units via canonical movement on Turn 1, then advance to Turn 2 Movement.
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
    options.hullDown ? { hullDownEntryAttempt: true } : undefined,
  );
  session = lockMovement(session, 'guest-0');

  for (const location of options.destroyedLocations ?? []) {
    session = appendEvent(
      session,
      createDamageAppliedEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        phase: GamePhase.Movement,
        unitId: 'guest-0',
        location,
        damage: 20,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
    );
  }

  session = advanceToNextMovementPhase(session);

  if (options.prone) {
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
        'Fell before movement',
      ),
    );
  }

  return session;
}

function authorityFor(
  capability: IMovementCapability,
  grid: IHexGrid = createHexGrid({ radius: 6 }),
  diceRoller?: DiceRoller,
): IIntentTranslationAuthorityContext {
  return {
    movementGrid: grid,
    movementByUnit: new Map([['guest-0', capability]]),
    ...(diceRoller ? { diceRoller } : {}),
  };
}

/**
 * Two-corridor grid from `(0,0)` facing North to `(0,2)`:
 * - Route S: `(0,0) -> (0,1)[elev 1] -> (0,2)[elev 0]` (4 entry + 1 turn for tripod = 5 MP)
 * - Route E: `(0,0) -> (1,0) -> (1,1) -> (0,2)` (3 entry + 3 turns for tripod = 6 MP)
 */
function twoCorridorGrid(): IHexGrid {
  const base = createHexGrid({ radius: 4 });
  const hexes = new Map(base.hexes);
  for (const [key, hex] of hexes.entries()) {
    hexes.set(key, { ...hex, terrain: '', elevation: 5 });
  }
  const open = (coord: IHexCoordinate, elevation: number): void => {
    const key = coordToKey(coord);
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Missing hex ${key}`);
    hexes.set(key, { ...existing, terrain: '', elevation });
  };
  open(ORIGIN, 0);
  open(S2, 0);
  open(S1, 1);
  open(SE1, 0);
  open(S1_SE, 0);
  return { ...base, hexes };
}

describe('P2P translateDeclareMovement ground turn rules & standing-up costs', () => {
  it('accepts BattleArmor free turns (Walk 1, 1 hex South ending SE = 1 MP) and in-place turn (0 MP)', () => {
    const session = movementSessionWithGuest();
    const baCap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementTerrainProfile: 'infantry',
      movementHeatProfile: 'none',
      turnsAreFree: true,
    };

    const move = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: S1,
        facing: Facing.Southeast,
        movementType: MovementType.Walk,
        mpUsed: 99,
        heatGenerated: 99,
      }),
      session,
      authorityFor(baCap),
    );
    expect(move.ok).toBe(true);
    if (!move.ok) return;
    expect(move.events[0].payload).toMatchObject({
      mpUsed: 1,
      heatGenerated: 0,
      path: [ORIGIN, S1],
    });

    const inPlace = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: ORIGIN,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 99,
        heatGenerated: 99,
      }),
      session,
      authorityFor(baCap),
    );
    expect(inPlace.ok).toBe(true);
    if (!inPlace.ok) return;
    expect(inPlace.events[0].payload).toMatchObject({ mpUsed: 0 });
  });

  it('prices intact TripodMek consecutive turns (and turn-aware route) while charging damaged-leg tripods normally', () => {
    const intact = movementSessionWithGuest({ isTripod: true });
    const walk2: IMovementCapability = { walkMP: 2, runMP: 3, jumpMP: 0 };

    const oneHexSouth = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: S1,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 2,
        heatGenerated: 1,
      }),
      intact,
      authorityFor(walk2),
    );
    expect(oneHexSouth.ok).toBe(true);
    if (!oneHexSouth.ok) return;
    expect(oneHexSouth.events[0].payload).toMatchObject({ mpUsed: 2 });

    // Turn-aware path on two-corridor grid: picks Route S (5 MP <= Walk 5) instead of Route E (6 MP).
    const walk5: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 0 };
    const corridor = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: S2,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 5,
        heatGenerated: 1,
      }),
      intact,
      authorityFor(walk5, twoCorridorGrid()),
    );
    expect(corridor.ok).toBe(true);
    if (!corridor.ok) return;
    expect(corridor.events[0].payload).toMatchObject({
      mpUsed: 5,
      path: [ORIGIN, S1, S2],
    });

    // Damaged-leg tripod loses consecutive-turn benefit (3 turns + 1 entry = 4 MP > Walk 3).
    const damaged = movementSessionWithGuest({
      isTripod: true,
      destroyedLocations: ['center_leg'],
    });
    const walk3: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };
    const rejected = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: S1,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 2,
        heatGenerated: 1,
      }),
      damaged,
      authorityFor(walk3),
    );
    expect(rejected).toMatchObject({ ok: false, reason: 'unsupported-intent' });
  });

  it('charges standing-up MP and grants free turns only before the first hex for prone Meks', () => {
    const prone = movementSessionWithGuest({ prone: true });
    const walk4: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    const walk5: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 0 };

    // Stand 2 + free initial turn N->S (0) + 2 clear entries = 4 MP <= Walk 4.
    const legal = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: S2,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 2,
        heatGenerated: 1,
      }),
      prone,
      authorityFor(walk4, undefined, PASSING_DICE_ROLLER),
    );
    expect(legal.ok).toBe(true);
    if (!legal.ok) return;
    expect(legal.events.map((event) => event.type)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.UnitStood,
      GameEventType.MovementDeclared,
      GameEventType.MovementLocked,
    ]);
    const legalDeclared = legal.events.find(
      (event) => event.type === GameEventType.MovementDeclared,
    );
    expect(legalDeclared?.payload as IMovementDeclaredPayload).toMatchObject({
      mpUsed: 4,
      path: [ORIGIN, S1, S2],
      hexesMoved: 2,
      standUpAttempt: true,
      standUpSucceeded: true,
    });

    // Stand 2 + 3 entries = 5 MP > Walk 4 -> rejected.
    const tooFar = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: S3,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 3,
        heatGenerated: 1,
      }),
      prone,
      authorityFor(walk4, undefined, PASSING_DICE_ROLLER),
    );
    expect(tooFar).toMatchObject({ ok: false, reason: 'unsupported-intent' });

    // Multi-waypoint path: turn before first hex is free, turn before second hex (S->SE) costs 1 MP.
    // Total = 2 (stand) + 0 + 1 + 1 + 1 = 5 MP: rejected at Walk 4, accepted at Walk 5.
    const waypointIntent = buildDeclareMovementIntent(GUEST_PEER, {
      unitId: 'guest-0',
      from: ORIGIN,
      to: S1_SE,
      facing: Facing.Southeast,
      movementType: MovementType.Walk,
      mpUsed: 5,
      heatGenerated: 1,
      path: [ORIGIN, S1, S1_SE],
    });
    expect(
      translateIntentToEvents(
        waypointIntent,
        prone,
        authorityFor(walk4, undefined, PASSING_DICE_ROLLER),
      ),
    ).toMatchObject({ ok: false, reason: 'unsupported-intent' });

    const waypointAccepted = translateIntentToEvents(
      waypointIntent,
      prone,
      authorityFor(walk5, undefined, PASSING_DICE_ROLLER),
    );
    expect(waypointAccepted.ok).toBe(true);
    if (!waypointAccepted.ok) return;
    const waypointDeclared = waypointAccepted.events.find(
      (event) => event.type === GameEventType.MovementDeclared,
    );
    expect(waypointDeclared?.payload as IMovementDeclaredPayload).toMatchObject(
      {
        mpUsed: 5,
        path: [ORIGIN, S1, S1_SE],
        hexesMoved: 2,
        standUpAttempt: true,
        standUpSucceeded: true,
      },
    );
  });

  it('grants free initial turns on Mek hull-down exit (3 MP) but not on tracked vehicle hull-down exit', () => {
    const hullDown = movementSessionWithGuest({ hullDown: true });
    const mekWalk3: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };
    const tankWalk2: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
    };

    // Mek: hull-down exit (2) + free turn N->SE (0) + 1 entry = 3 MP.
    const mekMove = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: SE1,
        facing: Facing.Southeast,
        movementType: MovementType.Walk,
        mpUsed: 3,
        heatGenerated: 1,
      }),
      hullDown,
      authorityFor(mekWalk3),
    );
    expect(mekMove.ok).toBe(true);
    if (!mekMove.ok) return;
    expect(mekMove.events[0].payload).toMatchObject({ mpUsed: 3 });

    // Tracked vehicle: exit costs 0 (no GET_UP), turns are NOT free -> 2 turns + 1 entry = 3 MP > Walk 2.
    const tankMove = translateIntentToEvents(
      buildDeclareMovementIntent(GUEST_PEER, {
        unitId: 'guest-0',
        from: ORIGIN,
        to: SE1,
        facing: Facing.Southeast,
        movementType: MovementType.Walk,
        mpUsed: 1,
        heatGenerated: 0,
      }),
      hullDown,
      authorityFor(tankWalk2),
    );
    expect(tankMove).toMatchObject({ ok: false, reason: 'unsupported-intent' });
  });
});
