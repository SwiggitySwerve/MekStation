/**
 * Plasma weapons, flamers set to heat and inferno missiles heat a target that
 * tracks heat, up to 15 points a turn from outside (TW p. 159; MegaMek
 * 48fcb2f64a1b, HeatResolver.java:464-473).
 */
import type {
  IAttackResolvedPayload,
  IGameEvent,
  IHeatPayload,
} from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import {
  buildScenario,
  runPhaseWithResult,
  ScriptedAttackAI,
  SequenceRandom,
} from '@/simulation/runner/__tests__/weaponAttackEvents.test-helpers';
import { GameEventType } from '@/types/gameplay';
import { applyEvent } from '@/utils/gameplay/gameState';

import {
  catalogBattle,
  type CatalogUnitFile,
  readCatalogUnit,
} from './catalogBattle';

const FAFNIR = 'battlemechs/5-civil-war/advanced/Fafnir FNR-5WB';
const FIRESTARTER = 'battlemechs/2-star-league/standard/Firestarter FS9-H';
const HELLION = 'battlemechs/5-civil-war/advanced/Hellion F';
const GUILLOTINE = 'battlemechs/1-age-of-war/advanced/Guillotine GLT-3N';
const REFLECTIVE = 'battlemechs/4-clan-invasion/standard/Mantis MTS-T2';
const TANK = 'vehicles/Demolisher II Heavy Tank';

const HIT = [6, 6];
/** The two dice of a location roll of 7: the center torso from the front. */
const TORSO = [3, 4];

/** The launcher's rounds are infernos. */
function withInfernos(file: string): CatalogUnitFile {
  const unit = readCatalogUnit(file);
  return {
    ...unit,
    criticalSlots: Object.fromEntries(
      Object.entries(unit.criticalSlots ?? {}).map(([location, slots]) => [
        location,
        slots.map((slot) =>
          slot === 'IS Ammo SRM-6' ? 'SRM Inferno Ammo' : slot,
        ),
      ]),
    ),
  };
}

function shoot(
  attacker: string | CatalogUnitFile,
  weapon: RegExp,
  dice: readonly number[],
  options: {
    readonly count?: number;
    readonly mode?: WeaponFireMode;
    readonly target?: string;
    readonly distance?: number;
  } = {},
) {
  const battle = catalogBattle(attacker, options.distance ?? 1, options.target);
  const weapons = battle.attacker.weapons
    .filter((mount) => weapon.test(mount.name))
    .slice(0, options.count ?? 1)
    .map((mount) => mount.id);
  const { mode } = options;
  const { events } = battle.fire(
    weapons,
    dice,
    mode && Object.fromEntries(weapons.map((id) => [id, mode])),
  );
  battle.nextWeaponPhase();
  const all = battle.session.getSession().events;
  return {
    battle,
    shots: events
      .filter((event) => event.type === GameEventType.AttackResolved)
      .map((event) => event.payload as IAttackResolvedPayload),
    outsideHeat: outsideHeat(all),
    all,
  };
}

const outsideHeat = (events: readonly IGameEvent[]): readonly number[] =>
  events
    .filter((event) => event.type === GameEventType.HeatGenerated)
    .map((event) => event.payload as IHeatPayload)
    .filter((heat) => heat.unitId === 'target' && heat.source === 'external')
    .map((heat) => heat.amount);

it('adds a die of heat to the damage of a Plasma Rifle', () => {
  const { shots, outsideHeat: heat } = shoot(FAFNIR, /plasma rifle/i, [
    ...HIT,
    ...TORSO,
    5,
    5,
  ]);

  expect(shots).toEqual([
    expect.objectContaining({ damage: 10, targetHeat: 5 }),
  ]);
  expect(heat).toEqual([5]);
});

it('burns a vehicle with a Plasma Rifle for two dice more, and no heat', () => {
  const { shots, outsideHeat: heat } = shoot(
    FAFNIR,
    /plasma rifle/i,
    [...HIT, 2, 1],
    { target: TANK },
  );

  expect(shots[0].damage).toBe(13);
  expect(shots[0].hitGroups?.map((group) => group.damage)).toEqual([5, 5, 3]);
  expect(shots[0]).not.toHaveProperty('targetHeat');
  expect(heat).toEqual([]);
});

it('stops outside heat at 15 points a turn', () => {
  const rifle = (location: readonly [number, number]) => [
    ...HIT,
    ...location,
    6,
  ];
  const { shots, outsideHeat: heat } = shoot(
    FAFNIR,
    /plasma rifle/i,
    [...rifle([1, 2]), ...rifle([5, 5]), ...rifle([5, 4])],
    { count: 3 },
  );

  expect(shots.map((shot) => shot.targetHeat)).toEqual([6, 6, 6]);
  expect(heat).toEqual([15]);
});

it.each([
  ['a flamer', FIRESTARTER, 2],
  ['an ER flamer', HELLION, 1],
])('heats the target with %s set to heat, without damage', (_, file, heat) => {
  const { shots, outsideHeat: added } = shoot(
    file,
    /flamer/i,
    [...HIT, ...TORSO],
    { mode: 'Heat' },
  );

  expect(shots).toEqual([
    expect.objectContaining({ damage: 0, targetHeat: heat }),
  ]);
  expect(added).toEqual([heat]);
});

it('damages the target with a flamer that is not set to heat', () => {
  const { shots, outsideHeat: heat } = shoot(FIRESTARTER, /flamer/i, [
    ...HIT,
    ...TORSO,
  ]);

  expect(shots).toEqual([expect.objectContaining({ damage: 2 })]);
  expect(heat).toEqual([]);
});

it('damages a vehicle with a flamer set to heat', () => {
  const { shots } = shoot(FIRESTARTER, /flamer/i, [...HIT, ...TORSO], {
    mode: 'Heat',
    target: TANK,
  });

  expect(shots).toEqual([expect.objectContaining({ damage: 2 })]);
});

it('halves the heat on reflective armor', () => {
  const { shots } = shoot(FAFNIR, /plasma rifle/i, [...HIT, ...TORSO, 5, 5], {
    target: REFLECTIVE,
  });

  expect(shots).toEqual([
    expect.objectContaining({ damage: 10, targetHeat: 2 }),
  ]);
});

it('heats the target by two for every inferno missile, without damage', () => {
  const {
    shots,
    outsideHeat: heat,
    battle,
  } = shoot(withInfernos(GUILLOTINE), /srm 6/i, [...HIT, 6, 6]);

  expect(shots).toEqual([
    expect.objectContaining({ damage: 0, targetHeat: 12 }),
  ]);
  expect(heat).toEqual([12]);
  const [bin] = Object.values(
    battle.session.getSession().currentState.units.attacker.ammoState ?? {},
  );
  expect(bin.maxRounds - bin.remainingRounds).toBe(6);
});

it('rebuilds the waiting heat from the recorded shot', () => {
  const { all, battle } = shoot(FAFNIR, /plasma rifle/i, [
    ...HIT,
    ...TORSO,
    5,
    5,
  ]);
  const shot = all.findIndex(
    (event) => event.type === GameEventType.AttackResolved,
  );
  const { currentState } = battle.session.getSession();

  expect(
    applyEvent(currentState, all[shot]).units.target.pendingExternalHeat,
  ).toBe(5);
});

it.each([
  ['a flamer set to heat', FIRESTARTER, /flamer/i, TORSO, 'Heat', 2],
  ['inferno missiles', withInfernos(GUILLOTINE), /srm 6/i, HIT, undefined, 12],
  ['a Plasma Rifle', FAFNIR, /plasma rifle/i, [...TORSO, 5], undefined, 5],
] as const)(
  'heats the target with %s in the simulator too',
  (_, file, weapon, dice, mode, heat) => {
    const { attacker, session } = catalogBattle(file, 1);
    const mount = attacker.weapons.find(({ name }) => weapon.test(name))!;
    const { ammoState } = session.getSession().currentState.units.attacker;
    const { events, state } = runPhaseWithResult({
      ...buildScenario({
        attackerWeapons: [mount],
        attackerStateOverride: { gunnery: 0, ammoState: { ...ammoState } },
      }),
      botPlayer: new ScriptedAttackAI(mount.id, mode),
      random: new SequenceRandom([...HIT, ...dice]),
    });

    const shot = events.find(
      (event) => event.type === GameEventType.AttackResolved,
    )?.payload;
    expect(shot).toMatchObject({ hit: true, targetHeat: heat });
    expect(state.units['opponent-1'].pendingExternalHeat).toBe(heat);
  },
);
