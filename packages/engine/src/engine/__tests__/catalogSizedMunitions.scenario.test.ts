/**
 * The special SRM and LRM rounds that name their launcher's size. Infernos burn
 * (TWGameManager.deliverInfernoMissiles, :7422-7780, MegaMek 48fcb2f64),
 * Fragmentation and Tandem-Charge follow the rules of the loose rounds
 * (`fragmentation.ts`, `tandemCharge.ts`), the others fire as the standard one.
 */
import {
  GameEventType,
  type IAttackResolvedPayload,
  type IDamageAppliedPayload,
} from '@/types/gameplay';
import { ammoFeedOrders } from '@/utils/gameplay/ammoFeedChoice';

import { catalogBattle, readCatalogUnit } from './catalogBattle';

const GUILLOTINE = 'battlemechs/1-age-of-war/advanced/Guillotine GLT-3N';
const TANK = 'vehicles/Demolisher II Heavy Tank';

/** The Guillotine with this round in its bin, and a second bin of another. */
function loadedWith(round: string, second?: string) {
  const unit = readCatalogUnit(GUILLOTINE);
  let added = second === undefined;
  return {
    ...unit,
    criticalSlots: Object.fromEntries(
      Object.entries(unit.criticalSlots ?? {}).map(([location, slots]) => [
        location,
        slots.map((slot) => {
          if (slot === 'IS Ammo SRM-6') return round;
          if (slot !== null || added) return slot;
          added = true;
          return second ?? null;
        }),
      ]),
    ),
  };
}

/** The attacker as the battle begins. */
function unitWith(round: string, second?: string) {
  const { session, attacker } = catalogBattle(
    loadedWith(round, second),
    1,
    TANK,
  );
  return session.getSession().currentState.units[attacker.id];
}

function fire(round: string) {
  const battle = catalogBattle(loadedWith(round), 1, TANK);
  const mount = battle.attacker.weapons.find((w) => /srm 6/i.test(w.name))!;
  const { events } = battle.fire([mount.id], [6, 6, 6, 6]);
  const unit =
    battle.session.getSession().currentState.units[battle.attacker.id];
  return {
    shot: events.find(({ type }) => type === GameEventType.AttackResolved)
      ?.payload as IAttackResolvedPayload | undefined,
    damage: events
      .filter(({ type }) => type === GameEventType.DamageApplied)
      .reduce((sum, e) => sum + (e.payload as IDamageAppliedPayload).damage, 0),
    left: Object.values(unit.ammoState!).map((bin) => bin.remainingRounds),
  };
}

it.each(['IS Ammo SRM-6 Inferno', 'Clan Ammo SRM-6 (Clan) Inferno'])(
  'burns with %s and spends one round of the bin for a salvo',
  (round) => {
    const { shot, damage, left } = fire(round);

    expect(shot).toMatchObject({ hit: true, damage: 0 });
    expect(shot!.hitGroups).toHaveLength(6);
    expect(damage).toBe(0);
    expect(Math.min(...left)).toBe(14);
  },
);

it('feeds infernos of another size to no SRM 6', () => {
  expect(fire('IS Ammo SRM-4 Inferno').shot).toBeUndefined();
});

it.each([
  ['Fragmentation', 0],
  ['Tandem-Charge', 12],
])('deals %s damage to a tank by its own rule', (kind, expected) => {
  const { shot, damage } = fire(`IS Ammo SRM-6 ${kind}`);

  expect(shot).toMatchObject({ hit: true });
  expect(damage).toBe(expected);
});

it.each([
  ['', 12],
  [' Fragmentation', 12],
  [' Tandem-Charge', 18],
])('lets a round of SRM-6%s explode for %i', (kind, expected) => {
  const bins = Object.values(unitWith(`IS Ammo SRM-6${kind}`).ammoState!);
  expect(
    bins
      .filter(({ weaponType }) => weaponType === 'srm-6')
      .map(({ damagePerRound }) => damagePerRound),
  ).toEqual(expect.arrayContaining([expected]));
});

it('names the round of each bin where the player picks one, and what it does', () => {
  const orders = (special: string) =>
    ammoFeedOrders(unitWith(special, 'IS Ammo SRM-6'), []);

  expect(orders('IS Ammo SRM-6 Inferno')).toEqual([
    expect.objectContaining({
      label: expect.stringMatching(/ Inferno, 15 rounds$/),
      detail: expect.not.stringContaining('No effect'),
    }),
  ]);
  expect(orders('IS Ammo SRM-6 Tandem-Charge')).toEqual([
    expect.objectContaining({
      label: expect.stringMatching(/ Tandem-Charge, 7 rounds$/),
      detail: expect.not.stringContaining('No effect'),
    }),
  ]);
});

it('knows the special round of every bin', () => {
  expect(
    Object.values(unitWith('IS Ammo SRM-6 Fragmentation').ammoState!).map(
      ({ weaponType, munition }) => [weaponType, munition],
    ),
  ).toContainEqual(['srm-6', 'fragmentation']);
});

it('keeps the bin names that saved campaigns hold for Clan light machine guns', () => {
  const bins = (file: string) =>
    Object.values(catalogBattle(file, 1, TANK).attacker.ammoState ?? {})
      .filter(({ weaponType }) => weaponType === 'clan-light-machine-gun')
      .map(({ binId, maxRounds }) => [binId, maxRounds]);

  expect(
    bins('battlemechs/5-civil-war/advanced/Dasher K').concat(
      bins('battlemechs/4-clan-invasion/advanced/Vixen 5'),
    ),
  ).toEqual([
    [expect.stringMatching(/^[a-z_]+-\d+-light-machine-gun-ammo-half$/), 100],
    [expect.stringMatching(/^[a-z_]+-\d+-light-machine-gun-ammo-full$/), 200],
  ]);
});
