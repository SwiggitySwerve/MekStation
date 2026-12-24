/**
 * Vehicles keep no heat (MegaMek 48fcb2f64 Mek.java:2451, Aero.java:1004,
 * Entity.java:6046-6047 for everything else).
 */
import { GameEventType } from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

it('a vehicle that moves and fires more than it could sink records no heat', () => {
  const { session, attacker, fire, nextWeaponPhase } = catalogBattle(
    'vehicles/Brutus Assault Tank',
    1,
    ATLAS,
  );
  fire(
    attacker.weapons.map(({ id }) => id),
    [3, 3],
  );
  nextWeaponPhase();

  const { events, currentState } = session.getSession();
  const own = events.filter((event) => event.actorId === attacker.id);
  expect(
    own.filter((event) => event.type === GameEventType.HeatGenerated),
  ).toEqual([]);
  const moveHeat = own.flatMap((event) =>
    event.type === GameEventType.MovementDeclared
      ? [(event.payload as { heatGenerated: number }).heatGenerated]
      : [],
  );
  expect(moveHeat.length).toBeGreaterThan(0);
  expect(moveHeat.filter((heat) => heat !== 0)).toEqual([]);
  expect(currentState.units[attacker.id].heat).toBe(0);
});
