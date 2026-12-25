/**
 * The three rounds of an ATM and an improved ATM (MegaMek 48fcb2f64
 * WeaponType.java:947-981, ATMHandler.java:78-91, CLIATMHandler.java:93-103):
 * High-Explosive missiles do 3 points out to 9 hexes, Extended-Range ones do 1
 * out to 27, and Standard ones do 2 out to 15.
 */
import type { IAIUnitState } from '@/simulation/ai/types';

import { weaponAsFiredAt } from '@/simulation/ai/AILoadedWeapon';
import {
  buildScenario,
  runPhase,
  ScriptedAttackAI,
  SequenceRandom,
} from '@/simulation/runner/__tests__/weaponAttackIndirectFire.test-helpers';
import {
  GameEventType,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IWeaponStatus,
} from '@/types/gameplay';
import { loadedStatus } from '@/utils/gameplay/mmlRounds';
import { mergeLiveAmmoIntoWeaponStatuses } from '@/utils/gameplay/weaponAmmoDisplay';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
} from './catalogBattle';

const HELLHOUND = 'battlemechs/4-clan-invasion/advanced/Hellhound 2';
const KOSHI = 'battlemechs/5-civil-war/standard/Koshi Z';

/** The unit with every bin of its ATMs holding this one round. */
function withRounds(file: string, round: string): CatalogUnitFile {
  const unit = readCatalogUnit(file);
  return {
    ...unit,
    criticalSlots: Object.fromEntries(
      Object.entries(unit.criticalSlots!).map(([location, slots]) => [
        location,
        slots.map(
          (slot) =>
            slot?.replace(/(Ammo i?ATM-\d+)( ER| HE)?/, `$1${round}`) ?? slot,
        ),
      ]),
    ),
  };
}

const damageDone = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .reduce(
      (sum, { payload }) => sum + (payload as IDamageAppliedPayload).damage,
      0,
    );

function setUp(file: string, round: string, distance: number) {
  const battle = catalogBattle(withRounds(file, round), distance);
  const launcher = battle.attacker.weapons.find((w) => /atm/i.test(w.name))!;
  return { battle, launcher, rack: Number(/\d+$/.exec(launcher.name)![0]) };
}

/** An attack and a cluster roll of 12, then hits on the center torso. */
const ALL_HIT = [
  6,
  6,
  6,
  6,
  ...Array.from({ length: 40 }, (_, die) => 3 + (die % 2)),
];

/** Damage a missile, when all of them hit. */
function fire(file: string, round: string, distance: number) {
  const { battle, launcher, rack } = setUp(file, round, distance);
  const { events } = battle.fire([launcher.id], ALL_HIT);
  const fired = events.some(
    ({ type }) => type === GameEventType.AttackResolved,
  );
  return fired ? damageDone(events) / rack : 'refused';
}

const ROUNDS = [
  // round, distance, points a missile
  [' HE', 9, 3],
  [' HE', 10, 'refused'],
  ['', 9, 2],
  ['', 15, 2],
  ['', 16, 'refused'],
  [' ER', 9, 1],
  [' ER', 27, 1],
  [' ER', 28, 'refused'],
] as const;

it.each(ROUNDS)('an ATM fires%s rounds at %i hexes for %s', (...shot) => {
  const [round, distance, points] = shot;
  expect(fire(HELLHOUND, round, distance)).toBe(points);
});

it.each(ROUNDS)('an iATM fires%s rounds at %i hexes for %s', (...shot) => {
  const [round, distance, points] = shot;
  expect(fire(KOSHI, round, distance)).toBe(points);
});

it.each([
  [' HE', 9, 3],
  ['', 15, 2],
  [' ER', 27, 1],
])('the computer and the player see the reach of%s rounds', (...load) => {
  const [round, longRange, points] = load;
  const { battle, launcher, rack } = setUp(HELLHOUND, round, 5);
  const { attacker } = battle.session.getSession().currentState.units;
  const { ammoState } = attacker;
  const status = {
    id: launcher.id,
    name: launcher.name,
    damage: launcher.damage,
    ranges: { short: 5, medium: 10, long: 15 },
  } as unknown as IWeaponStatus;
  const loaded = { damage: points * rack, ranges: { long: longRange } };

  expect(
    weaponAsFiredAt({ ammoState } as IAIUnitState, launcher, 5),
  ).toMatchObject({ longRange, damage: points * rack });
  expect(loadedStatus(status, ammoState)).toMatchObject(loaded);
  // The rows of the record sheet.
  expect(mergeLiveAmmoIntoWeaponStatuses([status], attacker)).toMatchObject([
    loaded,
  ]);
});

it.each([
  [' HE', 3],
  [' ER', 1],
])('the simulator fires%s rounds for %i a missile', (round, points) => {
  const { battle, launcher, rack } = setUp(HELLHOUND, round, 5);
  const { ammoState } = battle.session.getSession().currentState.units.attacker;
  const events = runPhase({
    ...buildScenario({
      includeSpotter: false,
      attackerWeapon: launcher,
      attackerOverrides: {
        gunnery: 0,
        ammoState: { ...ammoState },
        position: { q: 2, r: 0 },
      },
    }),
    botPlayer: new ScriptedAttackAI(launcher.id),
    random: new SequenceRandom(ALL_HIT),
  });

  expect(damageDone(events)).toBe(points * rack);
});
