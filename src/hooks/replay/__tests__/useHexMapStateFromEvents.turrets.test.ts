/** The replayed and hosted board turns turrets and torsos as the battle does. */
import { describe, expect, it } from '@jest/globals';
import { renderHook } from '@testing-library/react';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { Facing, GamePhase, GameSide } from '@/types/gameplay';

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

/** The hook's whole board after each jump, beside one folded from the opening. */
it('is the same after far jumps through a longer battle', () => {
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
  const { events } = session.getSession();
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
