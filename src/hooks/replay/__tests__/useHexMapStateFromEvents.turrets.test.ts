/** The replayed and hosted board draws a turret where the battle has it. */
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
