import { damageAgainst } from '@/simulation/ai/AIWeaponDamage';
/**
 * Reactive armor halves missiles and area effects, Ballistic-Reinforced armor
 * missiles and ballistic weapons (MegaMek 48fcb2f64a1b
 * TWDamageManager.java:3502-3575), and battle armor suits against anti-armor
 * missiles and a fuel tank blast (:3313-3328, AreaEffectHelper.java:997-1027).
 */
import {
  GameEventType,
  TerrainType,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IGameSession,
  type IUnitGameState,
  type IWeaponStatus,
} from '@/types/gameplay';
import { artilleryBlastEvents } from '@/utils/gameplay/artillery/blastDamage';
import { weaponImpactForStatus } from '@/utils/gameplay/combatProjection.weaponOptions';
import { damageStructure } from '@/utils/gameplay/fuelTankBlast';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { createMinimalGrid, toAIUnitState } from '../GameEngine.helpers';
import {
  catalogBattle,
  readCatalogUnit,
  reloaded,
  type CatalogUnitFile,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const AWESOME = 'battlemechs/2-star-league/standard/Awesome AWS-8Q';
const ATLAS_C3 = 'battlemechs/3-succession-wars/experimental/Atlas C 3';
const SRM_PLATOON = 'infantry/clan-foot-point-srm';
const REACTIVE_VEHICLE = 'vehicles/Bardiche Heavy Strike Tank';
const BALLISTIC_VEHICLE = 'vehicles/Behemoth Heavy Tank (Kurita Upgrade)';
const FIGHTER = 'aerospace/Kublai E';
const REACTIVE_SQUAD = 'battlearmor/Quirinus Battle Armor [MG](Sqd4)';
const REFLECTIVE_SQUAD =
  "battlearmor/Djinn Battle Armor (Reflective) 'Terrorizer' [Flamer] (Sqd4)";

const ACID = reloaded(ATLAS, /^IS Ammo SRM-6$/, 'SRM 6 Acid Ammo');
const TANDEM = reloaded(ATLAS, /^IS Ammo SRM-6$/, 'SRM Tandem-Charge Ammo');
const EMPEROR = 'battlemechs/1-age-of-war/standard/Emperor EMP-1A';
const PIERCING = reloaded(
  EMPEROR,
  /^IS Ammo AC\/5$/,
  'AC/5 Armor-Piercing Ammo',
);

/** A unit of the catalog in armor of this type. */
function armored(type: string, file: string = ATLAS): CatalogUnitFile {
  const unit = readCatalogUnit(file);
  return {
    ...unit,
    armor: { ...(unit.armor as object), type },
  } as unknown as CatalogUnitFile;
}

const armorOf = (unit: IUnitGameState): object => {
  const combat = unit.combatState;
  if (combat?.kind === 'vehicle') return combat.state.armor;
  return combat?.kind === 'aero' ? combat.state.armorByArc : unit.armor;
};

const totalArmor = (session: { getSession(): IGameSession }): number =>
  (
    Object.values(
      armorOf(session.getSession().currentState.units.target),
    ) as number[]
  ).reduce((sum, points) => sum + points, 0);

/** The armor one weapon takes off the target with a hit of 6+6. */
function armorLost(
  attacker: string | CatalogUnitFile,
  weapon: RegExp,
  target: string | CatalogUnitFile,
  distance = 3,
): number {
  const battle = catalogBattle(attacker, distance, target);
  const gun = battle.attacker.weapons.find(({ name }) => weapon.test(name))!;
  const before = totalArmor(battle.session);
  battle.fire([gun.id], [6, 6]);
  return before - totalArmor(battle.session);
}

const damageTo = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => payload as IDamageAppliedPayload)
    .filter(({ unitId }) => unitId === 'target');

/** Damage, armor and structure of each hit on a squad. */
function onSquad(
  attacker: CatalogUnitFile,
  target: string,
  dice: readonly number[],
) {
  const battle = catalogBattle(attacker, 3, target);
  const srm = battle.attacker.weapons.find(({ name }) => /SRM 6/.test(name))!;
  const { events } = battle.fire([srm.id], [6, 6, ...dice]);
  return damageTo(events).map((hit) => [
    hit.damage,
    hit.armorRemaining,
    hit.structureRemaining,
  ]);
}

describe('armor of a BattleMech that halves a weapon', () => {
  it.each([
    // Weapon, attacker, lost on standard, reactive and ballistic-reinforced.
    ['SRM 6', ATLAS, /SRM 6/, 8, 4, 4],
    ['LRM 20', ATLAS, /LRM 20/, 12, 5, 5],
    ['AC/20', ATLAS, /AC\/20/, 20, 20, 10],
    ['armor-piercing AC/5', PIERCING, /AC\/5/, 5, 5, 2],
    ['tandem-charge SRM 6', TANDEM, /SRM 6/, 8, 4, 4],
    ['PPC', AWESOME, /^PPC$/, 10, 10, 10],
    ['medium laser', ATLAS, /Medium Laser/, 5, 5, 5],
  ])('takes a %s', (_, attacker, weapon, standard, reactive, ballistic) => {
    expect(armorLost(attacker, weapon, ATLAS)).toBe(standard);
    expect(armorLost(attacker, weapon, armored('REACTIVE'))).toBe(reactive);
    expect(armorLost(attacker, weapon, armored('BALLISTIC_REINFORCED'))).toBe(
      ballistic,
    );
  });

  it('halves anti-armor missiles only when ballistic-reinforced', () => {
    // Acid SRMs take 2 off the cluster roll of 6: three land.
    expect(armorLost(ACID, /SRM 6/, ATLAS)).toBe(6);
    expect(armorLost(ACID, /SRM 6/, armored('REACTIVE'))).toBe(9);
    expect(armorLost(ACID, /SRM 6/, armored('BALLISTIC_REINFORCED'))).toBe(3);
  });

  it("takes a platoon's missiles in full", () => {
    const lost = (type: string) =>
      armorLost(SRM_PLATOON, /./, armored(type), 0);
    expect(lost('STANDARD')).toBeGreaterThan(1);
    expect(lost('REACTIVE')).toBe(lost('STANDARD'));
    expect(lost('BALLISTIC_REINFORCED')).toBe(lost('STANDARD'));
  });

  // MegaMek gives an infantry weapon's hit no type, lasers included.
  it("takes a platoon's lasers in full on reflective armor", () => {
    const lost = (type: string) =>
      armorLost('infantry/foot-demi-i-comguards-laser', /./, armored(type), 0);
    expect(lost('STANDARD')).toBeGreaterThan(1);
    expect(lost('REFLECTIVE')).toBe(lost('STANDARD'));
  });

  it.each([
    // An Arrow IV does 20 here, in four groups of five.
    ['REACTIVE', 8],
    ['BALLISTIC_REINFORCED', 20],
  ])('takes an artillery blast on %s armor for %i', (type, expected) => {
    const battle = catalogBattle(ATLAS_C3, 8, armored(type));
    const before = totalArmor(battle.session);
    const state = battle.session.getSession().currentState;
    const after = artilleryBlastEvents(
      battle.session.getSession(),
      {
        shell: { damage: 20, falloff: 10 },
        center: state.units.target.position,
        sourceId: 'attacker',
      },
      { d6Roller: () => 3, grid: createMinimalGrid(20) },
    );
    const left = new Map(
      damageTo(after).map((hit) => [hit.location, hit.armorRemaining]),
    );
    const lost = [...left].reduce(
      (sum, [location, remaining]) =>
        sum + state.units.target.armor[location] - remaining,
      0,
    );
    expect(before).toBeGreaterThan(20);
    expect(lost).toBe(expected);
  });
});

describe('armor of vehicles and aircraft that halves a weapon', () => {
  it('halves missiles on a reactive tank', () => {
    expect(
      armorLost(ATLAS, /SRM 6/, armored('STANDARD', REACTIVE_VEHICLE)),
    ).toBe(8);
    expect(armorLost(ATLAS, /SRM 6/, REACTIVE_VEHICLE)).toBe(4);
    expect(armorLost(ATLAS, /AC\/20/, REACTIVE_VEHICLE)).toBe(20);
  });

  it('halves an autocannon on a ballistic-reinforced tank', () => {
    expect(armorLost(ATLAS, /AC\/20/, BALLISTIC_VEHICLE)).toBe(10);
    expect(armorLost(ATLAS, /SRM 6/, BALLISTIC_VEHICLE)).toBe(4);
  });

  it('halves them on a fighter', () => {
    const lost = (weapon: RegExp, type: string) =>
      armorLost(ATLAS, weapon, armored(type, FIGHTER), 1);
    expect(lost(/AC\/20/, 'STANDARD')).toBe(20);
    expect(lost(/AC\/20/, 'BALLISTIC_REINFORCED')).toBe(10);
    expect(lost(/AC\/20/, 'REACTIVE')).toBe(20);
  });
});

describe('reflective and reactive battle armor', () => {
  /** A cluster roll of 11, which acid makes 9: five missiles land. */
  const FIVE_ACID = [6, 5];

  it.each([
    ['reactive', REACTIVE_SQUAD, [3, 5, 1], [3, 2, 1], [2, 0, 1]],
    ['reflective', REFLECTIVE_SQUAD, [3, 3, 1], [3, 0, 1], [1, 0, 0]],
  ])(
    'takes 3 of an anti-armor missile on a %s suit, or the armor left',
    (_, squad, first, second, third) => {
      expect(onSquad(ACID, squad, FIVE_ACID).slice(0, 3)).toEqual([
        first,
        second,
        third,
      ]);
    },
  );

  it.each([
    ['reactive', 5, REACTIVE_SQUAD],
    // 10 from the tank kills a trooper with 6 armor, and the rest is lost.
    ['reflective', 7, REFLECTIVE_SQUAD],
  ])('takes a fuel tank blast on a %s suit for %i', (_, damage, squad) => {
    const { session } = catalogBattle(ATLAS, 3, squad);
    const log = session.getSession();
    const grid = session.getGrid();
    const at = log.currentState.units.attacker.position;
    const key = coordToKey(at);
    grid.hexes.set(key, {
      ...grid.hexes.get(key)!,
      terrain: terrainStringFromFeatures([
        {
          type: TerrainType.Building,
          level: 1,
          constructionFactor: 15,
          fuelTankElevation: 1,
          fuelTankMagnitude: 40,
        },
      ]),
    });
    const after = damageStructure(
      log,
      { hex: at, damage: 15, attackerId: 'attacker' },
      { d6Roller: () => 3, grid },
    );
    expect(
      damageTo(after.events.slice(log.events.length)).map((hit) => hit.damage),
    ).toEqual(Array(4).fill(damage));
  });

  it('takes artillery in full on a reactive suit', () => {
    const battle = catalogBattle(ATLAS_C3, 8, REACTIVE_SQUAD);
    const events = artilleryBlastEvents(
      battle.session.getSession(),
      {
        shell: { damage: 4, falloff: 10 },
        center: battle.session.getSession().currentState.units.target.position,
        sourceId: 'attacker',
      },
      { d6Roller: () => 3, grid: createMinimalGrid(20) },
    );
    expect(damageTo(events).map((hit) => hit.damage)).toEqual([4, 4, 4, 4]);
  });
});

describe('what previews and the computer count', () => {
  function estimates(
    attacker: string | CatalogUnitFile,
    weapon: RegExp,
    target: string | CatalogUnitFile,
  ) {
    const battle = catalogBattle(attacker, 3, target);
    const gun = battle.attacker.weapons.find(({ name }) => weapon.test(name))!;
    const { units } = battle.session.getSession().currentState;
    const status = {
      ...gun,
      ranges: { short: 6, medium: 12, long: 20, extreme: 25 },
    } as unknown as IWeaponStatus;
    const shooter = toAIUnitState(units.attacker, battle.attacker.weapons, 4);
    return [
      weaponImpactForStatus(status, 3, units.target, units.attacker).damage,
      damageAgainst(
        gun,
        toAIUnitState(units.target, battle.target.weapons, 4),
        shooter,
      ),
    ];
  }

  it.each([
    ['SRM 6 on reactive armor', ATLAS, /SRM 6/, 'REACTIVE', 6],
    ['LRM 20 on reactive armor', ATLAS, /LRM 20/, 'REACTIVE', 8],
    ['AC/20 on reactive armor', ATLAS, /AC\/20/, 'REACTIVE', 20],
    [
      'AC/20 on ballistic-reinforced',
      ATLAS,
      /AC\/20/,
      'BALLISTIC_REINFORCED',
      10,
    ],
    ['PPC on reflective armor', AWESOME, /^PPC$/, 'REFLECTIVE', 5],
    ['PPC on standard armor', AWESOME, /^PPC$/, 'STANDARD', 10],
  ])('counts a %s', (_, attacker, weapon, type, damage) => {
    expect(estimates(attacker, weapon, armored(type))).toEqual([
      damage,
      damage,
    ]);
  });

  it.each([
    ['SRM 6 on a reactive suit', ATLAS, /SRM 6/, REACTIVE_SQUAD, 6],
    ['PPC on a reflective suit', AWESOME, /^PPC$/, REFLECTIVE_SQUAD, 5],
  ])('counts a %s', (_, attacker, weapon, squad, damage) => {
    expect(estimates(attacker, weapon, squad)).toEqual([damage, damage]);
  });
});
