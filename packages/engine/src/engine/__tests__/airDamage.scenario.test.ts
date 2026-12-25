/**
 * Guns of an aircraft in flight deal their fixed attack value for the range
 * (MegaMek 48fcb2f64 WeaponHandler.java:603-612, :1129-1140, :1466-1504).
 */
import type {
  IAMSInterceptionPayload,
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IDamageAppliedPayload,
  IGameEvent,
  IWeaponStatus,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import {
  airAttackValue,
  atmValues,
  attackValueGroups,
} from '@/utils/gameplay/aerospace/airDamage';
import { weaponImpactForStatus } from '@/utils/gameplay/combatProjection.weaponOptions';
import { applyDestroyedArtemisFcsToWeapons } from '@/utils/gameplay/fireControlLoss';

import { catalogBattle, readCatalogUnit } from './catalogBattle';
import { computerShot } from './computerShot';

const STUKA = 'aerospace/Stuka STU-K5';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const PLATOON = 'infantry/bandit-motorized-point-rifle';
const MISSILE_SCREEN = 'aerospace/Oo-Suzumebachi';

const payloads = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events
    .filter((event) => event.type === type)
    .map(({ payload }) => payload as unknown as T);

const blows = (events: readonly IGameEvent[]) =>
  payloads<IDamageAppliedPayload>(events, GameEventType.DamageApplied).map(
    ({ damage }) => damage,
  );

/** Two units apart in the air, or two hexes from a target on the ground. */
function battleOf(file: string, name: RegExp, target = STUKA, distance = 18) {
  const battle = catalogBattle(file, distance, target);
  const weapon = battle.session
    .getUnitWeapons('attacker')
    .find((mounted) => name.test(mounted.name));
  if (!weapon) throw new Error(`No ${String(name)}`);
  return { battle, weapon };
}

const VALUES = [
  ['an LRM rack', STUKA, /^LRM 20/, [5, 5, 2]],
  ['an SRM rack', STUKA, /^SRM 4/, [4]],
  ['a laser', STUKA, /^Large Laser/, [8]],
  ['an ATM', 'aerospace/Turk D', /^ATM/, [5, 5, 5, 5]],
  ['an MML', 'aerospace/Tatsu MIK-OF', /^MML/, [5, 3]],
  ['an LB-X cannon', 'aerospace/Huscarl HSCL-1-O', /LB 10/, [5, 1]],
  ['an Ultra cannon', 'aerospace/Eisensturm EST-OC', /Ultra/, [4, 3]],
  ['a rotary cannon', 'aerospace/Goth C', /Rotary/, [5, 5, 5, 5]],
  ['a rack with Artemis', 'aerospace/Eisensturm EST-OC', /^SRM/, [5, 5]],
  ['a HAG', 'aerospace/Visigoth E', /HAG/, [5, 5, 5, 5, 4]],
] as const;

it.each(VALUES)(
  'deals the attack value of %s in the air',
  (_name, file, name, expected) => {
    const { battle, weapon } = battleOf(file, name);
    // On the cluster table the two ones would bring in the fewest.
    const { events } = battle.fire([weapon.id], [6, 6, 1, 1]);
    expect(blows(events)).toEqual(expected);
  },
);

it.each(VALUES)(
  'has the computer battle deal %s the same',
  (_name, file, name, expected) => {
    const { battle, weapon } = battleOf(file, name);
    // The computer chooses the round of an LB-X, and this one has no other.
    const mode = /LB 10/.test(weapon.name) ? 'Cluster' : undefined;
    const events = computerShot(battle, weapon.id, mode);
    expect(blows(events)).toEqual(expected);
  },
);

it.each(VALUES)('foretells what %s deals', (_name, file, name, expected) => {
  const { battle, weapon } = battleOf(file, name);
  const { units } = battle.session.getSession().currentState;
  const status = {
    ...weapon,
    ranges: { short: 6, medium: 12, long: 20, extreme: 25 },
  } as unknown as IWeaponStatus;
  expect(
    weaponImpactForStatus(status, 2, units.target, units.attacker).damage,
  ).toBe(expected.reduce((sum, points) => sum + points, 0));
});

it('deals a rack its attack value at a target on the ground, and a platoon as ever', () => {
  const { battle, weapon } = battleOf(STUKA, /^LRM 20/, ATLAS);
  expect(blows(battle.fire([weapon.id], [6, 6]).events)).toEqual([5, 5, 2]);

  const men = battleOf(STUKA, /^LRM 20/, PLATOON);
  const { units } = men.battle.session.getSession().currentState;
  expect(
    airAttackValue(
      {
        weaponId: men.weapon.id,
        weaponName: men.weapon.name,
        attackValues: men.weapon.attackValues,
        shotsFired: 1,
        clusterRound: false,
      },
      units.target,
      18,
    ),
  ).toBeUndefined();
});

it('leaves a landed aircraft and a battle saved before its cluster rolls', () => {
  const { battle, weapon } = battleOf(STUKA, /^LRM 20/);
  battle.session.applyAttack('attacker', 'target', [weapon.id]);
  const [declared] = payloads<IAttackDeclaredPayload>(
    battle.session.getSession().events,
    GameEventType.AttackDeclared,
  );
  const [shot] = declared.weaponAttacks!;
  expect(shot.attackValues).toEqual([12, 12, 12, 0]);
  const { units } = battle.session.getSession().currentState;
  const old = {
    ...shot,
    attackValues: undefined,
    shotsFired: 1,
    clusterRound: false,
  };
  expect(airAttackValue(old, units.target, 1)).toBeUndefined();
});

it('has an anti-missile system take one die off the attack value', () => {
  const { battle, weapon } = battleOf(STUKA, /^LRM 20/, MISSILE_SCREEN);
  const { events } = battle.fire([weapon.id], [6, 6, 4]);
  expect(
    payloads<IAMSInterceptionPayload>(events, GameEventType.AMSInterception),
  ).toEqual([
    expect.objectContaining({
      resolution: 'attack-value',
      incomingProjectiles: 12,
      projectilesIntercepted: 4,
      projectilesRemaining: 8,
    }),
  ]);
  expect(blows(events)).toEqual([5, 3]);
});

it('deals nothing when the anti-missile system takes it all', () => {
  const { battle, weapon } = battleOf(STUKA, /^SRM 4/, MISSILE_SCREEN);
  const { events } = battle.fire([weapon.id], [6, 6, 5]);
  expect(blows(events).filter((points) => points > 0)).toEqual([]);
  const [shot] = payloads<IAttackResolvedPayload>(
    events,
    GameEventType.AttackResolved,
  );
  expect(shot).toMatchObject({ hit: false, damage: 0 });
});

it('halves the value of a glancing hit on a Low Profile aircraft', () => {
  const target = { ...readCatalogUnit(STUKA), quirks: ['low_profile'] };
  const shoot = (dice: readonly number[]) => {
    const battle = catalogBattle(STUKA, 18, target);
    const { id } = battle.session
      .getUnitWeapons('attacker')
      .find(({ name }) => name.startsWith('LRM 20'))!;
    return battle.fire([id], dice).events;
  };
  const [{ toHitNumber }] = payloads<IAttackResolvedPayload>(
    shoot([6, 6]),
    GameEventType.AttackResolved,
  );
  const low = Math.max(1, toHitNumber - 6);
  expect(blows(shoot([low, toHitNumber - low]))).toEqual([5, 1]);
});

it('drops to the plain value once the Artemis system is destroyed', () => {
  const { weapon } = battleOf('aerospace/Eisensturm EST-OC', /^LRM 20/);
  expect(weapon.attackValues).toEqual([16, 16, 16, 0]);
  const [left] = applyDestroyedArtemisFcsToWeapons(
    {
      destroyedArtemisFcs: [
        {
          kind: 'artemis_iv',
          location: 'nose',
          slotIndex: 0,
          linkedWeaponId: weapon.id,
        },
      ],
    } as unknown as Parameters<typeof applyDestroyedArtemisFcsToWeapons>[0],
    [weapon],
  );
  expect(left.attackValues).toEqual([12, 12, 12, 0]);
});

it('takes the value of the bracket the target is in', () => {
  const { battle, weapon } = battleOf('aerospace/Visigoth E', /HAG/);
  const { target } = battle.session.getSession().currentState.units;
  const at = (distance: number) =>
    airAttackValue(
      {
        ...weapon,
        weaponId: weapon.id,
        weaponName: weapon.name,
        shotsFired: 1,
        clusterRound: false,
      },
      target,
      distance,
    )?.value;
  expect([6, 7, 12, 13, 20, 21].map(at)).toEqual([24, 18, 18, 18, 18, 0]);
});

it('changes the value of an ATM with its rounds', () => {
  const standard = [20, 20, 0, 0] as const;
  expect(atmValues(standard, 'he')).toEqual([30, 0, 0, 0]);
  expect(atmValues(standard, 'er')).toEqual([10, 10, 10, 10]);
  expect(atmValues(standard, 'imp')).toEqual([10, 0, 0, 0]);
  expect(attackValueGroups(0, 5)).toEqual([]);
});
