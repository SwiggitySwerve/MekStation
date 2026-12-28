/**
 * Tandem-charge SRMs (MegaMek 48fcb2f64a1b SRMTandemChargeHandler.java): 2
 * damage that hardened and ferro-lamellor armor cannot reduce, a critical roll
 * at -2 where the armor held, a trooper of a squad killed on 10 or more, and
 * half the usual points against a platoon.
 */
import type {
  IAttackDeclaredPayload,
  IDamageAppliedPayload,
  IGameEvent,
} from '@/types/gameplay';

import {
  buildScenario,
  runPhase,
  ScriptedAttackAI,
  SequenceRandom,
} from '@/simulation/runner/__tests__/weaponAttackIndirectFire.test-helpers';
import { GameEventType } from '@/types/gameplay';
import { explosionDamagePerRound } from '@/utils/gameplay/ammoTracking/roundDamage';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';
import { of as payloads } from './catalogSupport.test-helpers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const PLATOON = 'infantry/clan-foot-point-flamer';
const TANK = 'vehicles/Demolisher Heavy Tank (Mk. I)';
const SQUAD = 'battlearmor/Fa Shih Battle Armor [MG](Sqd4)';

const TANDEM: CatalogUnitFile = (() => {
  const unit = readCatalogUnit(ATLAS);
  return {
    ...unit,
    criticalSlots: Object.fromEntries(
      Object.entries(unit.criticalSlots ?? {}).map(([location, slots]) => [
        location,
        slots.map((slot) =>
          slot === 'IS Ammo SRM-6' ? 'SRM Tandem-Charge Ammo' : slot,
        ),
      ]),
    ),
  };
})();

/** The Atlas in armor of this type. */
function armored(type: string): CatalogUnitFile {
  const unit = readCatalogUnit(ATLAS);
  return {
    ...unit,
    armor: { ...(unit.armor as object), type },
  } as unknown as CatalogUnitFile;
}

const srmOf = (battle: ICatalogBattle) =>
  battle.attacker.weapons.find(({ name }) => /SRM 6/.test(name))!;
const ammoOf = (battle: ICatalogBattle) =>
  battle.session.getSession().currentState.units.attacker.ammoState!;

/** An attack roll of 12 and a cluster roll of 2, so two missiles, then `dice`. */
function fire(
  rounds: CatalogUnitFile | string,
  target: CatalogUnitFile | string,
  dice: readonly number[] = [],
) {
  const battle = catalogBattle(rounds, 3, target);
  const { events } = battle.fire([srmOf(battle).id], [6, 6, 1, 1, ...dice]);
  return { battle, events };
}

const damageTo = (events: readonly IGameEvent[]) =>
  payloads<IDamageAppliedPayload>(events, GameEventType.DamageApplied).filter(
    ({ unitId }) => unitId !== 'attacker',
  );
const criticals = (events: readonly IGameEvent[]) =>
  events.filter(({ type }) => type === GameEventType.CriticalHitResolved);

/** A player's battle rolls two dice for every single one and reads the first. */
const single = (...dice: readonly number[]) => dice.flatMap((die) => [die, 1]);

/** A location of 7 on a 'Mech, then the critical roll and the slot. */
const oneHit = (critical: readonly [number, number]) => [
  3,
  4,
  ...single(...critical, 1, 1, 1, 1),
];

describe('tandem-charge SRMs', () => {
  it('come loose, a missile for each tube, and explode for 3 each', () => {
    const { battle } = fire(TANDEM, ATLAS);
    const [bin] = Object.values(ammoOf(battle)).filter(
      ({ munition }) => munition === 'tandem-charge',
    );
    expect(bin).toMatchObject({ maxRounds: 50, remainingRounds: 44 });
    expect(explosionDamagePerRound(bin, battle.attacker.weapons)).toBe(3);
  });

  it.each(['HARDENED', 'FERRO_LAMELLOR'])(
    'do their full 2 points to %s armor',
    (type) => {
      const lost = (rounds: CatalogUnitFile | string) => {
        const { battle, events } = fire(rounds, armored(type), oneHit([1, 1]));
        const [hit] = damageTo(events);
        return (battle.target.armor[hit.location] ?? 0) - hit.armorRemaining;
      };
      expect(lost(ATLAS)).toBe(1);
      expect(lost(TANDEM)).toBe(2);
    },
  );

  // A roll of 9 is 7 at -2, one of 10 is 8.
  it.each([
    ['ATLAS', 'STANDARD', [6, 4], false],
    ['TANDEM', 'STANDARD', [5, 4], false],
    ['TANDEM', 'STANDARD', [6, 4], true],
    ['TANDEM', 'HARDENED', [6, 4], false],
    ['TANDEM', 'FERRO_LAMELLOR', [6, 4], false],
  ] as const)(
    '%s rounds on %s armor with the roll %j reach a critical slot: %s',
    (rounds, armor, roll, reached) => {
      const { events } = fire(
        rounds === 'TANDEM' ? TANDEM : ATLAS,
        armored(armor),
        oneHit(roll),
      );
      expect(damageTo(events)[0].structureRemaining).toBeGreaterThan(0);
      expect(criticals(events).length > 0).toBe(reached);
    },
  );

  // SRMTandemChargeHandler.java: a glancing hit makes the roll -4, and the
  // blow itself takes 2 more (TWDamageManager.java:3179).
  // A BattleMech's criticals start at 8 and a tank's at 6 (Tank.java:2062), so
  // each takes the highest roll that -6 leaves short and -4 does not.
  it.each([
    ['a BattleMech', ATLAS, [6, 6]],
    ['a tank', TANK, [6, 5]],
  ] as const)(
    'roll at -6 on a glancing hit on a low-profile %s',
    (_name, file, crit) => {
      const quirks = { ...readCatalogUnit(file), quirks: ['low_profile'] };
      // The two missiles make the same rolls.
      const rolled = (attack: readonly [number, number]) => {
        const battle = catalogBattle(TANDEM, 3, quirks);
        const hit = [3, 4, ...single(...crit, 1, 1, 1, 1)];
        const { events } = battle.fire(
          [srmOf(battle).id],
          [...attack, 1, 1, ...hit, ...hit],
        );
        const [declared] = payloads<IAttackDeclaredPayload>(
          events,
          GameEventType.AttackDeclared,
        );
        return {
          events,
          toHit: declared.weaponAttacks![0].toHitNumber!,
        };
      };
      const clean = rolled([6, 6]);
      expect(criticals(clean.events).length).toBeGreaterThan(0);
      // A roll of exactly the number needed is a glancing hit.
      const glancing = rolled([clean.toHit - 1, 1]);
      expect(damageTo(glancing.events).length).toBeGreaterThan(0);
      expect(criticals(glancing.events)).toEqual([]);
    },
  );

  it('roll for a critical on a tank whose armor held', () => {
    // Location 7 and its critical roll of 12, less 2.
    const dice = [3, 4, ...single(6, 6, 1, 1, 1, 1)];
    expect(criticals(fire(ATLAS, TANK, dice).events)).toHaveLength(0);
    expect(criticals(fire(TANDEM, TANK, dice).events).length).toBeGreaterThan(
      0,
    );
  });

  // Each missile: the trooper struck, then 2d6.
  it.each([
    ['TANDEM', [1, 6, 4, 2, 5, 4], 1],
    ['TANDEM', [1, 5, 4, 2, 5, 4], 0],
    ['ATLAS', [1, 6, 4, 2, 5, 4], 0],
  ] as const)(
    '%s with the dice %j kill %i troopers',
    (rounds, dice, killed) => {
      const { events } = fire(
        rounds === 'TANDEM' ? TANDEM : ATLAS,
        SQUAD,
        single(...dice),
      );
      expect(damageTo(events)).toHaveLength(2);
      expect(
        events.filter(({ type }) => type === GameEventType.TrooperKilled),
      ).toHaveLength(killed);
    },
  );

  it('do half the usual points to a platoon', () => {
    const troopers = (rounds: CatalogUnitFile | string) =>
      damageTo(fire(rounds, PLATOON).events).reduce(
        (sum, { damage }) => sum + damage,
        0,
      );
    // ceil(12 / 5) = 3 and ceil(6 / 5) = 2, doubled in the open and halved by
    // this point's damage divisor of 2.
    expect(troopers(ATLAS)).toBe(3);
    expect(troopers(TANDEM)).toBe(2);
  });

  it.each([
    ['ATLAS', 0],
    ['TANDEM', 1],
  ] as const)('do so in the simulator: %s, %i', (rounds, killed) => {
    const inSimulator = (target: string, dice: readonly number[]) => {
      const battle = catalogBattle(
        rounds === 'TANDEM' ? TANDEM : ATLAS,
        3,
        target,
      );
      const launcher = srmOf(battle);
      const scene = buildScenario({
        includeSpotter: false,
        attackerWeapon: launcher,
        attackerOverrides: { ammoState: { ...ammoOf(battle) } },
      });
      return runPhase({
        ...scene,
        state: {
          ...scene.state,
          units: {
            ...scene.state.units,
            'opponent-1': {
              ...battle.session.getSession().currentState.units.target,
              id: 'opponent-1',
              position: { q: 3, r: 0 },
            },
          },
        },
        botPlayer: new ScriptedAttackAI(launcher.id),
        random: new SequenceRandom([6, 6, 1, 1, ...dice]),
      });
    };
    expect(
      inSimulator(SQUAD, [1, 6, 4, 2, 5, 4]).filter(
        ({ type }) => type === GameEventType.TrooperKilled,
      ),
    ).toHaveLength(killed);
    expect(
      criticals(inSimulator(ATLAS, [3, 4, 6, 4, 1, 1, 1, 1])).length > 0,
    ).toBe(killed === 1);
  });
});
