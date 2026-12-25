/** The replayed and hosted board turns turrets and torsos as the battle does. */
import { describe, expect, it } from '@jest/globals';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { Facing } from '@/types/gameplay';

import { deriveHexMapStateFromEvents } from '../useHexMapStateFromEvents';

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
});
