/** The replayed and hosted board turns turrets and torsos as the battle does. */
import { describe, expect, it } from '@jest/globals';
import { renderHook } from '@testing-library/react';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { Facing } from '@/types/gameplay';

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

  it('is the same after steps forward and back as after a full replay', () => {
    const { session } = catalogBattle(
      'battlemechs/2-star-league/standard/Atlas AS7-D',
      3,
    );
    const { facing } = session.getSession().currentState.units.attacker;
    session.torsoTwist('attacker', ((facing + 1) % 6) as Facing);
    session.torsoTwist('attacker', ((facing + 5) % 6) as Facing);
    const { events } = session.getSession();
    const forward = events.map(({ sequence }) => sequence);
    const { result, rerender } = renderHook(
      ({ at }) => useHexMapStateFromEvents(events, at),
      { initialProps: { at: -1 } },
    );

    for (const at of [...forward, ...forward.toReversed(), Infinity]) {
      rerender({ at });
      expect(result.current.tokens).toEqual(
        deriveHexMapStateFromEvents(events, at).tokens,
      );
    }
  });
});
