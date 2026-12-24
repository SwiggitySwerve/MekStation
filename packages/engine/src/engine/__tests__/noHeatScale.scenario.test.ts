/**
 * Vehicles keep no heat (MegaMek 48fcb2f64 Mek.java:2451, Aero.java:1004,
 * Entity.java:6046-6047 for everything else).
 */
import type { IGameEvent, IHeatPayload } from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runHeatPhase } from '@/simulation/runner/phases/postCombat';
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
    own.filter(
      (event) =>
        event.type === GameEventType.HeatGenerated ||
        event.type === GameEventType.HeatDissipated,
    ),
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

it.each([
  [0, []],
  // A battle saved by an older version: the heat cools away.
  [
    30,
    [
      [GameEventType.HeatGenerated, 0],
      [GameEventType.HeatDissipated, -10],
    ],
  ],
])('a simulated tank with %s heat records %j', (heat, recorded) => {
  const { session, attacker } = catalogBattle(
    'vehicles/Brutus Assault Tank',
    1,
    ATLAS,
  );
  const { currentState } = session.getSession();
  const tank = { ...currentState.units[attacker.id], heat, heatSinks: 10 };
  const events: IGameEvent[] = [];
  runHeatPhase({
    state: {
      ...currentState,
      units: { ...currentState.units, [attacker.id]: tank },
    },
    events,
    gameId: 'simulated',
    random: new SeededRandom(7),
  });
  expect(
    events
      .filter(
        ({ type, payload }) =>
          (type === GameEventType.HeatGenerated ||
            type === GameEventType.HeatDissipated) &&
          (payload as IHeatPayload).unitId === attacker.id,
      )
      .map(({ type, payload }) => [type, (payload as IHeatPayload).amount]),
  ).toEqual(recorded);
});
