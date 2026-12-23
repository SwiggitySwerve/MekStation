/**
 * Anti-missile systems choose their own targets after every attack is declared
 * (MegaMek 48fcb2f64a1b, TWGameManager.java:10654-10815, Entity.java:8470-8539)
 * and are not weapons to fire (Entity.java:5363).
 */
import type {
  IAMSInterceptionPayload,
  IAttackResolvedPayload,
  IGameEvent,
  IHeatPayload,
} from '@/types/gameplay';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { createAmmoConsumedEvent } from '@/utils/gameplay/gameEvents';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';
import { recordEvent } from './recordEvent';

const CATAPULT = 'battlemechs/1-age-of-war/standard/Catapult CPLT-C1';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const EXTERMINATOR = 'battlemechs/2-star-league/standard/Exterminator EXT-4C';
const BLACK_HAWK = 'battlemechs/3-succession-wars/advanced/Black Hawk A';
const SPATHA = 'battlemechs/4-clan-invasion/standard/Spatha SP1-X';
const MALAK = 'battlemechs/5-civil-war/experimental/Malak C-MK-OE Eminus';
const SLING = 'battlemechs/2-star-league/advanced/Sling SL-1G';

/** The unit with its LRM rounds renamed, as a custom design may name them. */
function withSemiGuided(file: string): CatalogUnitFile {
  const unit = readCatalogUnit(file);
  return {
    ...unit,
    criticalSlots: Object.fromEntries(
      Object.entries(unit.criticalSlots ?? {}).map(([location, slots]) => [
        location,
        slots.map((slot) =>
          slot?.startsWith('IS Ammo LRM') ? `${slot} Semi-guided` : slot,
        ),
      ]),
    ),
  } as CatalogUnitFile;
}

const weaponIds = (battle: ICatalogBattle, name: RegExp): string[] =>
  battle.attacker.weapons
    .filter((weapon) => name.test(weapon.name))
    .map((weapon) => weapon.id);

const payloads = <T>(events: readonly IGameEvent[], type: GameEventType): T[] =>
  events
    .filter((event) => event.type === type)
    .map((event) => event.payload as unknown as T);

const interceptions = (events: readonly IGameEvent[]) =>
  payloads<IAMSInterceptionPayload>(events, GameEventType.AMSInterception);
const resolutions = (events: readonly IGameEvent[]) =>
  payloads<IAttackResolvedPayload>(events, GameEventType.AttackResolved);

const targetAmmoUsed = (events: readonly IGameEvent[]) =>
  events.filter(
    (event) =>
      event.type === GameEventType.AmmoConsumed &&
      (event.payload as { unitId: string }).unitId === 'target',
  ).length;

describe('automatic anti-missile fire', () => {
  it('takes 4 off the cluster roll of one of two equal volleys, once a turn', () => {
    const battle = catalogBattle(CATAPULT, 7, EXTERMINATOR);
    const [first, second] = weaponIds(battle, /LRM 15/);
    // Both attack rolls, then the first cluster roll: 11, counted as 7.
    const { events } = battle.fire([first, second], [6, 6, 6, 6, 6, 5]);

    expect(interceptions(events)).toEqual([
      expect.objectContaining({
        incomingWeaponId: first,
        incomingProjectiles: 15,
        projectilesRemaining: 9,
        projectilesIntercepted: 6,
        ammoConsumed: 1,
        ammoRemaining: 11,
        heat: 1,
      }),
    ]);
    expect(targetAmmoUsed(events)).toBe(1);
    expect(resolutions(events).map((r) => r.damage)).toEqual([
      9,
      expect.any(Number),
    ]);
  });

  it('passes over an attack that misses and engages one that hits', () => {
    const battle = catalogBattle(CATAPULT, 7, EXTERMINATOR);
    const [first, second] = weaponIds(battle, /LRM 15/);
    const { events } = battle.fire([first, second], [1, 1, 6, 6, 6, 5]);

    expect(interceptions(events).map((p) => p.incomingWeaponId)).toEqual([
      second,
    ]);
    expect(resolutions(events)[0]).toMatchObject({ hit: false, roll: 2 });
    expect(resolutions(events)[1]).toMatchObject({ hit: true, damage: 9 });
  });

  it('takes the most dangerous volley, not the first declared', () => {
    const battle = catalogBattle(ATLAS, 7, EXTERMINATOR);
    const [srm] = weaponIds(battle, /SRM 6/);
    const [lrm] = weaponIds(battle, /LRM 20/);
    const { events } = battle.fire([srm, lrm], [6, 6, 6, 6]);

    expect(interceptions(events).map((p) => p.incomingWeaponId)).toEqual([lrm]);
  });

  it('fires each of two Clan systems at its own volley from their own bin', () => {
    const battle = catalogBattle(CATAPULT, 7, BLACK_HAWK);
    const lrms = weaponIds(battle, /LRM 15/);
    const { events } = battle.fire(lrms, [6, 6, 6, 6]);

    expect(interceptions(events).map((p) => p.incomingWeaponId)).toEqual(lrms);
    expect(new Set(interceptions(events).map((p) => p.amsWeaponId)).size).toBe(
      2,
    );
    expect(interceptions(events).at(-1)?.ammoRemaining).toBe(22);
  });

  it('engages a semi-guided volley that only hits because of TAG', () => {
    const battle = catalogBattle(withSemiGuided(SLING), 10, EXTERMINATOR);
    const [tag] = weaponIds(battle, /^TAG/);
    const [lrm] = weaponIds(battle, /LRM 5/);
    // The target walks three hexes, so TAG removes its movement modifier.
    const { session } = battle;
    const at = () => session.getSession().currentState;
    while (at().phase !== GamePhase.Movement) session.advancePhase();
    const { position } = at().units.target;
    session.applyMovement(
      'target',
      { q: position.q, r: position.r + 3 },
      Facing.South,
      MovementType.Walk,
    );
    battle.nextWeaponPhase();
    // TAG rolls 12, then the missiles 4: one short of the declared number.
    const { events } = battle.fire([lrm, tag], [6, 6, 2, 2, 6, 5]);

    expect(resolutions(events)[1]).toMatchObject({
      weaponId: lrm,
      roll: 4,
      toHitNumber: 4,
      hit: true,
    });
    expect(interceptions(events).map((p) => p.incomingWeaponId)).toEqual([lrm]);
  });

  it('stops once its bin is empty', () => {
    const battle = catalogBattle(CATAPULT, 7, EXTERMINATOR);
    const bin = Object.values(
      battle.session.getSession().currentState.units.target.ammoState ?? {},
    ).find((slot) => slot.weaponType === 'ams');
    if (!bin) throw new Error('No AMS bin');
    recordEvent(battle.session, ({ id, currentState }, sequence) =>
      createAmmoConsumedEvent(
        id,
        sequence,
        currentState.turn,
        GamePhase.WeaponAttack,
        'target',
        bin.binId,
        bin.weaponType,
        bin.remainingRounds,
        0,
      ),
    );
    const { events } = battle.fire(weaponIds(battle, /LRM 15/), [6, 6, 6, 6]);

    expect(interceptions(events)).toEqual([]);
    expect(targetAmmoUsed(events)).toBe(0);
  });

  it('adds its heat to the defender in the heat phase', () => {
    const battle = catalogBattle(CATAPULT, 7, SPATHA);
    const from = battle.session.getSession().events.length;
    const { events } = battle.fire(weaponIds(battle, /LRM 15/), [6, 6, 6, 6]);
    // A laser system uses heat and no ammunition.
    expect(interceptions(events)).toEqual([
      expect.objectContaining({ ammoConsumed: 0, heat: 7 }),
    ]);

    battle.nextWeaponPhase();
    const firing = payloads<IHeatPayload>(
      battle.session.getSession().events.slice(from),
      GameEventType.HeatGenerated,
    ).filter((p) => p.unitId === 'target' && p.source === 'firing');
    expect(firing.map((p) => p.amount)).toEqual([7]);
  });

  it('counts a Streak as a cluster roll of 11 less 4', () => {
    const battle = catalogBattle(SPATHA, 5, EXTERMINATOR);
    const [streak] = weaponIds(battle, /Streak SRM 6/);
    const { events } = battle.fire([streak], [6, 6]);

    expect(interceptions(events)).toEqual([
      expect.objectContaining({
        incomingProjectiles: 6,
        projectilesRemaining: 4,
      }),
    ]);
    expect(resolutions(events)[0].damage).toBe(8);
  });

  it.each([
    [3, 0, 0],
    [4, 1, 5],
  ])(
    'destroys a Thunderbolt on a %i only up to 3',
    (roll, remaining, damage) => {
      const battle = catalogBattle(MALAK, 7, EXTERMINATOR);
      const [thunderbolt] = weaponIds(battle, /Thunderbolt/);
      const { events } = battle.fire([thunderbolt], [6, 6, roll]);

      expect(interceptions(events)).toEqual([
        expect.objectContaining({
          resolution: 'single-missile',
          projectilesRemaining: remaining,
          roll: [roll],
        }),
      ]);
      expect(resolutions(events)[0].damage).toBe(damage);
      expect(
        events.filter((e) => e.type === GameEventType.DamageApplied).length > 0,
      ).toBe(damage > 0);
    },
  );
});

describe('an anti-missile system declared as a weapon', () => {
  it('is refused and spends nothing', () => {
    const battle = catalogBattle(EXTERMINATOR, 1);
    const [ams] = weaponIds(battle, /Anti-Missile/);
    const { events } = battle.fire([ams], [6, 6]);

    expect(
      payloads<{ weaponId: string; details: string }>(
        events,
        GameEventType.AttackInvalid,
      ),
    ).toEqual([
      expect.objectContaining({
        weaponId: ams,
        details: 'Anti-Missile System fires by itself at incoming missiles',
      }),
    ]);
    expect(resolutions(events)).toEqual([]);
    expect(events.some((e) => e.type === GameEventType.AmmoConsumed)).toBe(
      false,
    );
    expect(battle.session.getSession().currentState.units.attacker.side).toBe(
      GameSide.Player,
    );
  });
});
