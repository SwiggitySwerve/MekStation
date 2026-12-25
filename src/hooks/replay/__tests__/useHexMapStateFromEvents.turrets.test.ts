/** The replayed and hosted board turns turrets and torsos as the battle does. */
import { describe, expect, it } from '@jest/globals';
import { renderHook } from '@testing-library/react';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import { Facing, GamePhase, GameSide, type IGameEvent } from '@/types/gameplay';

import {
  deriveHexMapStateFromEvents,
  useHexMapStateFromEvents,
} from '../useHexMapStateFromEvents';

describe('a Vedette on the replayed board', () => {
  it('has both turrets drawn where they were turned', () => {
    const { session } = catalogBattle('vehicles/Vedette Medium Tank V-G7X', 3);
    session.pivotTurret('attacker', Facing.Southeast);
    session.pivotTurret('attacker', Facing.Southwest, 'front');

    const { tokens } = deriveHexMapStateFromEvents(
      session.getSession().events,
      Infinity,
    );

    expect(tokens.find((t) => t.unitId === 'attacker')).toMatchObject({
      turretFacing: Facing.Southeast,
      frontTurretFacing: Facing.Southwest,
    });
    expect(tokens.find((t) => t.unitId === 'target')).not.toHaveProperty(
      'turretFacing',
    );
  });
});

describe("a 'Mech on the replayed board", () => {
  it('has its torso where it was turned, from the turn on', () => {
    const { session } = catalogBattle(
      'battlemechs/2-star-league/standard/Atlas AS7-D',
      3,
    );
    const { facing } = session.getSession().currentState.units.attacker;
    const turned = ((facing + 1) % 6) as Facing;
    const tokenAt = (sequence: number) =>
      deriveHexMapStateFromEvents(
        session.getSession().events,
        sequence,
      ).tokens.find((t) => t.unitId === 'attacker');
    const before = session.getSession().events.at(-1)!.sequence;
    session.torsoTwist('attacker', turned);

    expect(tokenAt(Infinity)).toMatchObject({
      facing,
      secondaryFacing: turned,
    });
    expect(tokenAt(before)).not.toHaveProperty('secondaryFacing');
  });

  it('shows each turn its own torso, forward, back and in a longer log', () => {
    const { session, nextWeaponPhase } = catalogBattle(
      'battlemechs/2-star-league/standard/Atlas AS7-D',
      3,
    );
    const { facing } = session.getSession().currentState.units.attacker;
    const twistTo = (side: number) => {
      const to = ((facing + side) % 6) as Facing;
      session.torsoTwist('attacker', to);
      const { events } = session.getSession();
      return { events, at: events[events.length - 1].sequence, to };
    };
    const first = twistTo(1);
    nextWeaponPhase();
    const second = twistTo(5);
    const { result, rerender } = renderHook(
      ({ events, at }) => useHexMapStateFromEvents(events, at),
      { initialProps: first },
    );

    for (const { events, at, to } of [
      first,
      second,
      { ...second, at: first.at, to: first.to },
      second,
    ]) {
      rerender({ events, at, to });
      expect(
        result.current.tokens.find((t) => t.unitId === 'attacker'),
      ).toMatchObject({ secondaryFacing: to });
      expect(result.current.tokens).toEqual(
        deriveHexMapStateFromEvents(events, at).tokens,
      );
    }
  });
});

/** A battle fought to its end, with a turned torso in each turn. */
function longerBattle(): readonly IGameEvent[] {
  const { session } = catalogBattle(
    'battlemechs/2-star-league/standard/Atlas AS7-D',
    3,
    'battlemechs/2-star-league/standard/Atlas AS7-D',
    [],
    { friend: 'vehicles/Vedette Medium Tank V-G7X', turnLimit: 12 },
  );
  while (!session.isGameOver()) {
    const { phase, turn, units } = session.getSession().currentState;
    if (phase === GamePhase.WeaponAttack && !units.attacker.destroyed) {
      const side = turn % 2 === 0 ? 1 : 5;
      session.torsoTwist(
        'attacker',
        ((units.attacker.facing + side) % 6) as Facing,
      );
    }
    session.runAITurn(GameSide.Player);
    session.runAITurn(GameSide.Opponent);
    session.advancePhase();
  }
  return session.getSession().events;
}

/** The hook's whole board after each jump, beside one folded from the opening. */
it('is the same after far jumps through a longer battle', () => {
  const events = longerBattle();
  const last = events.at(-1)!.sequence;
  const { result, rerender } = renderHook(
    ({ at }) => useHexMapStateFromEvents(events, at),
    { initialProps: { at: -1 } },
  );
  const allOver = events.map((_, step) => (step * 137) % events.length);

  // Far forward, far back, before the opening, the end, then all over the log.
  for (const at of [last, 1, -1, Infinity, 0, last, ...allOver, Infinity]) {
    rerender({ at });
    expect(result.current).toEqual(deriveHexMapStateFromEvents(events, at));
  }
});

it('is the same on the live board, whose events arrive a few at a time', () => {
  const events = longerBattle();
  const mirrorOf = (received: readonly IGameEvent[]) => {
    const built = buildMirrorSessionGated(received);
    if (built.kind !== 'session') throw new Error(built.kind);
    return built;
  };
  let before: readonly IGameEvent[] = [];
  let torsos = 0;
  const { result, rerender } = renderHook(
    ({ events: shown, session }) =>
      useHexMapStateFromEvents(shown, Infinity, session.currentState),
    { initialProps: mirrorOf(events.slice(0, 1)) },
  );
  for (let count = 1; count <= events.length; count += 23) {
    const received = events.slice(0, count);
    const live = mirrorOf(received);
    // Copies are records this page has not seen, so all of them are checked.
    expect(live).toEqual(mirrorOf(JSON.parse(JSON.stringify(received))));
    // A record already checked is not read a second time.
    before.forEach((event, index) => expect(live.events[index]).toBe(event));
    before = live.events;
    rerender(live);
    expect(result.current).toEqual(
      deriveHexMapStateFromEvents(live.events, Infinity),
    );
    torsos += result.current.tokens.filter(
      (token) => token.secondaryFacing !== undefined,
    ).length;
  }
  expect(torsos).toBeGreaterThan(0);
});
