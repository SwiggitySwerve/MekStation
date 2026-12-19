/**
 * Hosted shooting lock for both seats, under either first-turn order.
 *
 * A browser run (273-battle-edges) had the guest fire and the host pass,
 * after which the host saw no `Lock shooting`. This file drives the whole
 * surface from a mirror rebuilt out of real engine events, one render per
 * seat, so a fault in the surface would show here:
 *
 *   - after the first activation, neither seat may lock shooting and only
 *     the seat that still owes an activation gets orders;
 *   - after the final activation, both seats get an enabled `Lock shooting`
 *     that sends AdvancePhase, and no shot has resolved yet.
 *
 * A declaration is the engine's own pair, `AttackDeclared` followed by
 * `lockAttack` (as `applyInteractiveSessionAttack` writes it); a pass is
 * `passPhaseActivation`. The host-stream variant withholds the guest's
 * sealed declaration, as the wire audience catalog seals it to its actor.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 * @spec openspec/specs/multiplayer-game-surface/spec.md
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import type {
  IGameEvent,
  IGameIntent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import {
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
} from '@/types/gameplay/GameSessionInterfaces';
import { createAttackDeclaredEvent } from '@/utils/gameplay/gameEvents/combat';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  lockAttack,
  passPhaseActivation,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import {
  chooseFirstMover,
  rollInitiative,
} from '@/utils/gameplay/turnSequence';

import { NetworkedGameSurface } from '../NetworkedGameSurface';

const HOST = 'pid_host';
const GUEST = 'pid_guest';

/** Alpha sorts first, so the host commands `GameSide.Player`. */
const SEATS: readonly IMatchSeat[] = [
  {
    slotId: 'alpha-1',
    side: 'Alpha',
    seatNumber: 1,
    occupant: { playerId: HOST, displayName: 'Host' },
    kind: 'human',
    ready: true,
  },
  {
    slotId: 'bravo-1',
    side: 'Bravo',
    seatNumber: 1,
    occupant: { playerId: GUEST, displayName: 'Guest' },
    kind: 'human',
    ready: true,
  },
];

const UNIT_OF: Record<GameSide, string> = {
  [GameSide.Player]: 'player-1',
  [GameSide.Opponent]: 'opponent-1',
};

const SEAT_OF: Record<GameSide, string> = {
  [GameSide.Player]: HOST,
  [GameSide.Opponent]: GUEST,
};

function other(side: GameSide): GameSide {
  return side === GameSide.Player ? GameSide.Opponent : GameSide.Player;
}

/** A second host unit, so the shooting window holds three actors. */
const HOST_WINGMAN = {
  id: 'player-2',
  name: 'Atlas II',
  side: GameSide.Player,
  unitRef: 'atlas-as7-d',
  pilotRef: 'pilot-3',
  gunnery: 4,
  piloting: 5,
} as const;

/** Initiative to the host (6+6 vs 1+1), who picks `firstMover`. */
function sequencedShooting(
  firstMover: GameSide,
  extraUnits: readonly (typeof HOST_WINGMAN)[] = [],
): IGameSession {
  const setup = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      {
        id: 'player-1',
        name: 'Atlas',
        side: GameSide.Player,
        unitRef: 'atlas-as7-d',
        pilotRef: 'pilot-1',
        gunnery: 4,
        piloting: 5,
      },
      {
        id: 'opponent-1',
        name: 'Marauder',
        side: GameSide.Opponent,
        unitRef: 'marauder-mad-3r',
        pilotRef: 'pilot-2',
        gunnery: 4,
        piloting: 5,
      },
      ...extraUnits,
    ],
    {
      sequencedTurns: true,
      id: 'turn-lock-fixture',
      createdAt: '2026-05-19T00:00:00.000Z',
    },
  );
  const dice = [6, 6, 1, 1];
  let session = chooseFirstMover(
    rollInitiative(
      startGame(setup, GameSide.Player),
      undefined,
      () => dice.shift()!,
    ),
    GameSide.Player,
    firstMover,
  );
  // Both units hold in movement; any window before shooting is passed too.
  for (let guard = 0; session.currentState.phase !== GamePhase.WeaponAttack; ) {
    if (++guard > 12) throw new Error('fixture never reached shooting');
    const active = getActivePhaseUnitId(session);
    session = active
      ? passPhaseActivation(session, active)
      : advancePhase(session);
  }
  expect(session.currentState.firstMover).toBe(firstMover);
  expect(getActivePhaseUnitId(session)).toBe(UNIT_OF[firstMover]);
  return session;
}

/** The engine's declaration: AttackDeclared, then the attacker's lock. */
function declareShot(session: IGameSession, side: GameSide): IGameSession {
  return declareShotBy(session, UNIT_OF[side], UNIT_OF[other(side)]);
}

function declareShotBy(
  session: IGameSession,
  attackerId: string,
  targetId: string,
): IGameSession {
  expect(getActivePhaseUnitId(session)).toBe(attackerId);
  const declared = appendEvent(
    session,
    createAttackDeclaredEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      attackerId,
      targetId,
      weapons: ['medium-laser-1'],
      toHitNumber: 8,
      modifiers: [],
    }),
  );
  return lockAttack(declared, attackerId);
}

function pass(session: IGameSession, side: GameSide): IGameSession {
  expect(getActivePhaseUnitId(session)).toBe(UNIT_OF[side]);
  return passPhaseActivation(session, UNIT_OF[side]);
}

/** The viewer's stream: another seat's sealed declaration is withheld. */
function sealedStreamFor(
  events: readonly IGameEvent[],
  viewer: GameSide,
): readonly IGameEvent[] {
  return events.filter(
    (event) =>
      event.type !== GameEventType.AttackDeclared ||
      event.actorId === UNIT_OF[viewer],
  );
}

/**
 * The player wire omits the authority sequence. The client numbers each
 * delivery as received. A reveal is published before the declarations it
 * releases, so that order can differ from the original battle record.
 */
function deliveredStreamFor(events: readonly IGameEvent[], viewer: GameSide) {
  const delivered = [...sealedStreamFor(events, viewer)];
  if (events.some((event) => event.type === GameEventType.AttacksRevealed)) {
    delivered.push(
      ...events.filter(
        (event) =>
          event.type === GameEventType.AttackDeclared &&
          event.actorId !== UNIT_OF[viewer],
      ),
    );
  }
  return delivered.map((event, sequence) => ({ ...event, sequence }));
}

function renderSeat(events: readonly IGameEvent[], side: GameSide) {
  const onSendGameIntent = jest.fn<boolean, [IGameIntent]>(() => true);
  render(
    <NetworkedGameSurface
      mirrorSession={buildMirrorSession(events)}
      mirrorEvents={events}
      seats={SEATS}
      playerId={SEAT_OF[side]}
      hostPlayerId={HOST}
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={onSendGameIntent}
    />,
  );
  return onSendGameIntent;
}

const lockButton = () =>
  screen.queryByRole('button', { name: 'Lock shooting' });

type Action = 'declare' | 'pass';

const ORDERS: ReadonlyArray<{
  readonly name: string;
  readonly firstMover: GameSide;
  readonly first: Action;
  readonly last: Action;
}> = [
  // 273-battle-edges: guest leads, guest fires, host passes last.
  {
    name: 'guest first: guest fires, host passes',
    firstMover: GameSide.Opponent,
    first: 'declare',
    last: 'pass',
  },
  {
    name: 'guest first: guest passes, host fires',
    firstMover: GameSide.Opponent,
    first: 'pass',
    last: 'declare',
  },
  {
    name: 'host first: host fires, guest passes',
    firstMover: GameSide.Player,
    first: 'declare',
    last: 'pass',
  },
  {
    name: 'host first: host passes, guest fires',
    firstMover: GameSide.Player,
    first: 'pass',
    last: 'declare',
  },
];

function perform(session: IGameSession, side: GameSide, action: Action) {
  return action === 'declare'
    ? declareShot(session, side)
    : pass(session, side);
}

const SEATS_UNDER_TEST = [
  ['host', GameSide.Player],
  ['guest', GameSide.Opponent],
] as const;

const STREAMS = [
  ['authoritative stream', (events: readonly IGameEvent[]) => events],
  ['sealed viewer stream', sealedStreamFor],
  ['locally numbered player deliveries', deliveredStreamFor],
] as const;

describe.each(ORDERS)('hosted shooting lock, $name', (order) => {
  const leader = order.firstMover;
  const trailer = other(leader);
  let afterFirst: IGameSession;
  let afterLast: IGameSession;
  beforeAll(() => {
    afterFirst = perform(sequencedShooting(leader), leader, order.first);
    afterLast = perform(afterFirst, trailer, order.last);
  });

  it('the engine waits on the trailer, then accepts the lock with no shot resolved', () => {
    expect(getActivePhaseUnitId(afterFirst)).toBe(UNIT_OF[trailer]);
    expect(getActivePhaseUnitId(afterLast)).toBeNull();
    const types = afterLast.events.map((e) => e.type);
    expect(types).toContain(GameEventType.AttacksRevealed);
    expect(types).not.toContain(GameEventType.AttackResolved);
    expect(afterLast.currentState.phase).toBe(GamePhase.WeaponAttack);
  });

  describe.each(STREAMS)('%s', (_label, streamFor) => {
    describe.each(SEATS_UNDER_TEST)('%s seat', (_seat, viewer) => {
      it('offers no lock after the first activation; only the trailer gets orders', () => {
        renderSeat(streamFor(afterFirst.events, viewer), viewer);
        expect(lockButton()).toBeNull();
        expect(screen.queryByTestId('advance-phase-button')).toBeNull();
        if (viewer === trailer) {
          expect(
            screen.getByRole('button', { name: 'Pass activation' }),
          ).toBeEnabled();
          expect(screen.queryByTestId('waiting-for-opponent')).toBeNull();
        } else {
          expect(screen.getByTestId('waiting-for-opponent')).toBeVisible();
          expect(
            screen.queryByRole('button', { name: 'Pass activation' }),
          ).toBeNull();
        }
      });

      it('offers an enabled Lock shooting after the final activation and sends AdvancePhase', () => {
        const events = streamFor(afterLast.events, viewer);
        expect(
          events.some((e) => e.type === GameEventType.AttackResolved),
        ).toBe(false);
        const mirror = buildMirrorSession(events)!;
        expect(mirror.events.map((e) => [e.id, e.sequence])).toEqual(
          events.map((e) => [e.id, e.sequence]),
        );
        expect(mirror.currentState.units).toEqual(afterLast.currentState.units);
        const send = renderSeat(events, viewer);
        const lock = lockButton();
        expect(lock).not.toBeNull();
        expect(lock).toBeEnabled();
        expect(lock).toHaveAttribute('data-testid', 'advance-phase-button');
        expect(screen.queryByTestId('waiting-for-opponent')).toBeNull();
        expect(
          screen.queryByRole('button', { name: 'Pass activation' }),
        ).toBeNull();
        expect(
          screen.queryByRole('button', { name: 'Declare all available shots' }),
        ).toBeNull();
        fireEvent.click(lock!);
        expect(send).toHaveBeenCalledTimes(1);
        expect(toServerIntent(send.mock.calls[0][0])).toMatchObject({
          kind: 'AdvancePhase',
        });
      });
    });
  });
});

const SIDE_OF_UNIT: Readonly<Record<string, GameSide>> = {
  'player-1': GameSide.Player,
  [HOST_WINGMAN.id]: GameSide.Player,
  'opponent-1': GameSide.Opponent,
};

/**
 * Worst-case delivery for the next window: the viewer sees its own side's
 * declarations in place, and every other side's sealed declaration arrives
 * only after the PhaseChanged that closed shooting, numbered as received.
 */
function lateRevealDeliveriesFor(
  events: readonly IGameEvent[],
  viewer: GameSide,
) {
  const foreign = (event: IGameEvent) =>
    event.type === GameEventType.AttackDeclared &&
    SIDE_OF_UNIT[event.actorId!] !== viewer;
  return [
    ...events.filter((event) => !foreign(event)),
    ...events.filter(foreign),
  ].map((event, sequence) => ({ ...event, sequence }));
}

/**
 * Weapon -> physical with three actors. Shooting declarations from the
 * other side are delivered after the window has already closed, so the
 * mirror folds an AttackDeclared (which sets Planning) inside the physical
 * window. Neither seat may get shooting back, and the physical window keeps
 * the engine's owner (none: no unit is adjacent) and lock states.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */
describe.each([
  ['guest first', GameSide.Opponent],
  ['host first', GameSide.Player],
] as const)(
  'late reveal across weapon -> physical, %s',
  (_name, firstMover) => {
    let authority: IGameSession;
    beforeAll(() => {
      let session = sequencedShooting(firstMover, [HOST_WINGMAN]);
      const opponent = UNIT_OF[GameSide.Opponent];
      for (let guard = 0; ; ) {
        if (++guard > 6) throw new Error('shooting window never closed');
        const attacker = getActivePhaseUnitId(session);
        if (!attacker) break;
        session = declareShotBy(
          session,
          attacker,
          attacker === opponent ? UNIT_OF[GameSide.Player] : opponent,
        );
      }
      authority = advancePhase(session);
    });

    it('the engine opens physical with every shot declared and none resolved', () => {
      const declared = authority.events.filter(
        (e) => e.type === GameEventType.AttackDeclared,
      );
      expect(declared.map((e) => e.actorId).sort()).toEqual(
        ['opponent-1', 'player-1', 'player-2'].sort(),
      );
      const types = authority.events.map((e) => e.type);
      expect(types.at(-1)).toBe(GameEventType.PhaseChanged);
      expect(types).toContain(GameEventType.AttacksRevealed);
      expect(types).not.toContain(GameEventType.AttackResolved);
      expect(authority.currentState.phase).toBe(GamePhase.PhysicalAttack);
      expect(getActivePhaseUnitId(authority)).toBeNull();
    });

    describe.each(SEATS_UNDER_TEST)('%s seat', (_seat, viewer) => {
      it('keeps the physical window and its owner; no seat regains shooting', () => {
        const events = lateRevealDeliveriesFor(authority.events, viewer);
        // This sequence includes earlier changes into movement and shooting.
        const phaseChange = events
          .map((e) => e.type)
          .lastIndexOf(GameEventType.PhaseChanged);
        expect(phaseChange).toBeGreaterThan(0);
        const late = events
          .slice(phaseChange + 1)
          .filter((e) => e.type === GameEventType.AttackDeclared);
        expect(late.length).toBeGreaterThan(0);
        expect(late.every((e) => SIDE_OF_UNIT[e.actorId!] !== viewer)).toBe(
          true,
        );

        const mirror = buildMirrorSession(events)!;
        expect(mirror.events.map((e) => [e.id, e.sequence])).toEqual(
          events.map((e) => [e.id, e.sequence]),
        );
        expect(mirror.currentState.phase).toBe(GamePhase.PhysicalAttack);
        expect(getActivePhaseUnitId(mirror)).toBe(
          getActivePhaseUnitId(authority),
        );
        const locks = (session: IGameSession) =>
          Object.fromEntries(
            Object.entries(session.currentState.units).map(([id, unit]) => [
              id,
              unit.lockState,
            ]),
          );
        expect(locks(mirror)).toEqual(locks(authority));
        expect(Object.values(locks(mirror))).not.toContain(LockState.Planning);

        const send = renderSeat(events, viewer);
        expect(lockButton()).toBeNull();
        expect(
          screen.queryByRole('button', { name: 'Declare all available shots' }),
        ).toBeNull();
        expect(
          screen.queryByRole('button', { name: 'Pass activation' }),
        ).toBeNull();
        expect(screen.queryByTestId('waiting-for-opponent')).toBeNull();
        const resolve = screen.getByRole('button', { name: 'Resolve melee' });
        expect(resolve).toBeEnabled();
        expect(resolve).toHaveAttribute('data-testid', 'advance-phase-button');
        fireEvent.click(resolve);
        expect(send).toHaveBeenCalledTimes(1);
        expect(toServerIntent(send.mock.calls[0][0])).toMatchObject({
          kind: 'AdvancePhase',
        });
      });
    });
  },
);
