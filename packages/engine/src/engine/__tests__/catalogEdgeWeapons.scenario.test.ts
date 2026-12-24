/**
 * Edge on the attack roll that jams an autocannon or blows up a RISC laser
 * pulse module (MegaMek 48fcb2f64a1b: UltraWeaponHandler.java:164-260,
 * RACHandler.java:83-86, PulseLaserWeaponHandler.java:72-82,
 * EnergyWeaponHandler.java:83-100): one point buys one new roll, and only
 * another roll inside the jam or explosion range lets it happen.
 */
import type { IGameEvent, IWeaponJamChangedPayload } from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { GameEventType } from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { projectAssignedPilotAbilities } from '@/utils/gameplay/pilotAbilityProjection';

import { catalogBattle } from './catalogBattle';

const SENTINEL = 'battlemechs/2-star-league/advanced/Sentinel STN-3L';
const TEMPLAR = 'battlemechs/6-dark-age/standard/Templar TLR1-ORISC';
const JAM = 'edge_when_uac_jams_or_malfunctions';
const RISC = 'edge_when_risc_fail';

/** An attack roll of 2, then what the new roll shows. */
const TWO = [1, 1];
const SEVEN = [3, 4];

function fire(
  file: string,
  weapon: RegExp,
  mode: WeaponFireMode,
  dice: readonly number[],
  abilities: readonly string[],
) {
  const battle = catalogBattle(file, 4, undefined, [], {
    attackerPilot: projectAssignedPilotAbilities({
      abilities: abilities.map((abilityId) => ({
        abilityId,
        acquiredDate: '3050-01-01',
      })),
    }),
  });
  const { id } = battle.attacker.weapons.find((w) => weapon.test(w.name))!;
  const { events } = battle.fire([id], dice, { [id]: mode });
  const { currentState, ...session } = battle.session.getSession();
  const unit = currentState.units[battle.attacker.id];
  expect(
    hydrateGameSessionFromEvents(session.id, session.events).currentState.units,
  ).toEqual(currentState.units);
  return { events, unit, id };
}

const jams = (events: readonly IGameEvent[]) =>
  events
    .filter((e) => e.type === GameEventType.WeaponJamChanged)
    .map((e) => e.payload as IWeaponJamChangedPayload);

const blewUp = (events: readonly IGameEvent[]) =>
  events.some((e) => e.type === GameEventType.CriticalHitResolved);

describe('Edge against an Ultra autocannon jam', () => {
  const shoot = (dice: readonly number[], abilities: readonly string[]) =>
    fire(SENTINEL, /ultra/i, 'Burst2', dice, abilities);

  it('rolls again and keeps the gun working', () => {
    const { events, unit } = shoot([...TWO, ...SEVEN], [JAM]);

    expect(jams(events)).toEqual([
      expect.objectContaining({
        jammed: false,
        roll: 7,
        edgeTrigger: JAM,
        edgePointsRemaining: 0,
      }),
    ]);
    expect(unit.jammedWeapons ?? []).toEqual([]);
    expect(unit.edgePointsRemaining).toBe(0);
  });

  it('jams all the same when the new roll is a 2', () => {
    const { events, unit, id } = shoot([...TWO, ...TWO], [JAM]);

    expect(jams(events)).toEqual([
      expect.objectContaining({ jammed: true, edgePointsRemaining: 0 }),
    ]);
    expect(unit.jammedWeapons).toEqual([id]);
  });

  it('needs the trigger', () => {
    const { events } = shoot([...TWO, ...SEVEN], [RISC]);

    expect(jams(events)).toEqual([
      expect.objectContaining({ jammed: true, roll: 2 }),
    ]);
    expect(jams(events)[0]).not.toHaveProperty('edgeTrigger');
  });
});

describe('Edge against a RISC laser pulse module', () => {
  const shoot = (dice: readonly number[], abilities: readonly string[]) =>
    fire(TEMPLAR, /^Large Laser$/, 'Pulse', dice, abilities);

  it('rolls again and keeps the module', () => {
    const { events, unit } = shoot([...TWO, ...SEVEN], [RISC]);

    expect(blewUp(events)).toBe(false);
    expect(jams(events)).toEqual([
      expect.objectContaining({
        jammed: false,
        roll: 7,
        edgeTrigger: RISC,
        edgePointsRemaining: 0,
      }),
    ]);
    expect(unit.edgePointsRemaining).toBe(0);
  });

  it('blows up all the same when the new roll is a 2', () => {
    const { events, unit } = shoot([...TWO, ...TWO], [RISC]);

    expect(blewUp(events)).toBe(true);
    expect(unit.edgePointsRemaining).toBe(0);
  });

  it('blows up without the trigger', () => {
    expect(blewUp(shoot(TWO, [JAM]).events)).toBe(true);
  });
});
