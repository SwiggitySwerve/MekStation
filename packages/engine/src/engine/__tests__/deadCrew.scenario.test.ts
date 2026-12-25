/**
 * A crew killed in a vehicle that otherwise still stands is dead in the
 * battle's result, for every kind of unit (MegaMek 48fcb2f64
 * TWGameManager.java CRIT_CREW_KILLED: `getCrew().setDoomed(true)`).
 */
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';

import { deriveUnitCombatDeltas } from '@/lib/battle-session/outcome/combatOutcome';
import { PilotFinalStatus } from '@/types/combat/CombatOutcome';
import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';
import {
  createCriticalHitResolvedEvent,
  createPilotHitEvent,
} from '@/utils/gameplay/gameEvents';
import {
  appendEvent,
  hydrateGameSessionFromEvents,
} from '@/utils/gameplay/gameSessionCore';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const MANTICORE = 'vehicles/Manticore Heavy Tank';
const VTOL = 'vehicles/Aeron Strike VTOL';
const STUKA = 'aerospace/Stuka STU-K5';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** The target's result, from a session read back from its events. */
function resultOf(events: readonly IGameEvent[], id: string): IUnitCombatDelta {
  const session = hydrateGameSessionFromEvents(id, [...events]);
  return deriveUnitCombatDeltas(session).find(
    ({ unitId }) => unitId === 'target',
  )!;
}

const resultAfter = (
  { session }: ICatalogBattle,
  ...steps: ((base: {
    readonly gameId: string;
    readonly sequence: number;
  }) => IGameEvent)[]
) => {
  let next = session.getSession();
  for (const step of steps)
    next = appendEvent(
      next,
      step({ gameId: next.id, sequence: next.events.length }),
    );
  return resultOf(next.events, next.id);
};

const crewHit =
  (effect: string) =>
  (base: { readonly gameId: string; readonly sequence: number }) =>
    createCriticalHitResolvedEvent({
      ...base,
      turn: 1,
      phase: GamePhase.WeaponAttack,
      unitId: 'target',
      location: 'Front',
      slotIndex: 0,
      componentType: 'crew',
      componentName: 'Crew',
      effect: effect as never,
      destroyed: false,
    });

const DEAD = {
  conscious: true,
  wounds: 0,
  killed: true,
  finalStatus: PilotFinalStatus.KIA,
};

it('counts the crew a shot killed as dead', () => {
  const battle = catalogBattle(ATLAS, 3, MANTICORE);
  const laser = battle.attacker.weapons.find(({ id }) => /laser/.test(id))!;
  // The hit, the front through the armor, a critical and its 12 on the table.
  const { events } = battle.fire([laser.id], [6, 6, 1, 1, 6, 6, 6, 6, 6, 6]);
  expect(events.map(({ type }) => type)).toContain(GameEventType.UnitDestroyed);
  const { events: all, id } = battle.session.getSession();
  expect(resultOf(all, id)).toMatchObject({
    isVehicle: true,
    destroyed: true,
    pilotState: DEAD,
  });
});

it.each([
  ['a tank', MANTICORE, ['crew_killed']],
  ['a tank hit twice at the driver', MANTICORE, ['driver_hit', 'driver_hit']],
  ['a VTOL', VTOL, ['crew_killed']],
  ['a VTOL hit twice at the copilot', VTOL, ['copilot_hit', 'copilot_hit']],
])('counts the crew of %s as dead', (_name, design, effects) => {
  expect(
    resultAfter(catalogBattle(ATLAS, 3, design), ...effects.map(crewHit)),
  ).toMatchObject({ isVehicle: true, pilotState: DEAD });
});

it('leaves a crew alive after a stun or one hit driver', () => {
  const result = resultAfter(
    catalogBattle(ATLAS, 3, MANTICORE),
    crewHit('crew_stunned'),
    crewHit('driver_hit'),
  );
  expect(result.destroyed).toBe(false);
  expect(result.pilotState.killed).toBe(false);
});

it.each([
  ['an aircraft', STUKA],
  ['a ProtoMech', 'protomechs/Basilisk 2'],
  ["a 'Mech", ATLAS],
])('goes by the six hits of the pilot of %s', (_name, design) => {
  const hit = (total: number) =>
    resultAfter(catalogBattle(ATLAS, 3, design), ({ gameId, sequence }) =>
      createPilotHitEvent(
        gameId,
        sequence,
        1,
        GamePhase.WeaponAttack,
        'target',
        total,
        total,
        'head_hit',
        true,
        true,
      ),
    );
  expect(hit(5).pilotState.killed).toBe(false);
  const dead = hit(6);
  expect(dead.pilotState).toMatchObject({ wounds: 6, killed: true });
  expect(dead).not.toHaveProperty('isVehicle');
});
