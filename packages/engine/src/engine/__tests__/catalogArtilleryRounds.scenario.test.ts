/** The special rounds of the tube artillery, fired by a catalog 'Mech. */
import {
  type ArtilleryRound,
  GameEventType,
  type IAmmoConsumedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IHexAttackResolvedPayload,
  type IHexCoordinate,
  type IMinefieldChangedPayload,
  TerrainType,
} from '@/types/gameplay';
import { artilleryWeapon } from '@/utils/gameplay/artillery/artilleryWeapons';
import { shellBlast } from '@/utils/gameplay/artillery/blast';
import { blastOfShot } from '@/utils/gameplay/artillery/rounds';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';
import { hexNeighbors } from '@/utils/gameplay/hexMath';
import {
  effectiveSessionGrid,
  terrainFeaturesAt,
} from '@/utils/gameplay/sessionTerrain';

import { createMinimalGrid } from '../GameEngine.helpers';
import {
  catalogBattle,
  type CatalogUnitFile,
  type ICatalogBattle,
  type ICatalogBattleSetting,
  readCatalogUnit,
} from './catalogBattle';
import { of } from './catalogSupport.test-helpers';
import { tubeCarrier, type TubeGun } from './tubeCarrier';

const battleWith = (
  gun: TubeGun,
  round: string,
  setting: ICatalogBattleSetting = {},
  distance = 10,
) => catalogBattle(tubeCarrier(gun, round), distance, undefined, [], setting);

const targetHex = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units.target.position;

function order(
  battle: ICatalogBattle,
  hex: IHexCoordinate,
  round?: ArtilleryRound,
) {
  const target = {
    attackerId: 'attacker',
    hex,
    targetKind: 'artillery' as const,
    ...(round && { round }),
  };
  const gun = previewHexAttack({
    session: battle.session.getSession(),
    grid: createMinimalGrid(20),
    ...target,
    unitWeapons: battle.attacker.weapons,
  }).weapons.find(({ shot }) => shot);
  if (!gun) throw new Error('no gun can fire that');
  battle.session.applyHexAttack({ ...target, weaponIds: [gun.weaponId] });
}

const shot = (events: readonly IGameEvent[]) =>
  of<IHexAttackResolvedPayload>(events, GameEventType.HexAttackResolved)[0];
const bin = (events: readonly IGameEvent[]) =>
  of<IAmmoConsumedPayload>(events, GameEventType.AmmoConsumed)[0]?.binId;
const damage = (events: readonly IGameEvent[]) =>
  of<IDamageAppliedPayload>(events, GameEventType.DamageApplied);
const mines = (events: readonly IGameEvent[]) =>
  of<IMinefieldChangedPayload>(events, GameEventType.MinefieldChanged);

// ArtilleryWeaponDistantFireHandler.java:459-468, MinefieldManager.java:190-222.
describe('FASCAM rounds', () => {
  it.each([
    ['Long Tom', 25],
    ['Sniper', 20],
    ['Thumper', 15],
  ] as const)(
    'of the %s lay mines of strength %d in the hex and hurt nobody',
    (gun, density) => {
      const battle = battleWith(gun, 'FASCAM');
      const hex = targetHex(battle);
      order(battle, hex, 'fascam');
      const { events } = battle.fire([], [6, 6]);

      expect(bin(events)).toMatch(/fascam/);
      expect(shot(events)).toMatchObject({
        hit: true,
        landed: hex,
        round: 'fascam',
        damage: 0,
      });
      expect(mines(events)).toEqual([
        expect.objectContaining({
          operation: 'add',
          hex,
          minefield: expect.objectContaining({ type: 'conventional', density }),
        }),
      ]);
      expect(damage(events)).toEqual([]);
    },
  );

  it('add to the mines already there, up to 30', () => {
    const battle = battleWith('Long Tom', 'FASCAM');
    const hex = targetHex(battle);
    order(battle, hex, 'fascam');
    battle.fire([], [6, 6]);
    battle.nextWeaponPhase();
    order(battle, hex, 'fascam');
    const { events } = battle.fire([], [6, 6]);
    expect(mines(events).at(-1)?.minefield?.density).toBe(30);
  });

  it('that miss lay their mines where the shell drifts', () => {
    const battle = battleWith('Sniper', 'FASCAM');
    const hex = targetHex(battle);
    order(battle, hex, 'fascam');
    const { events } = battle.fire([], [1, 2, 4]);
    const { landed, hit } = shot(events);
    expect(hit).toBe(false);
    expect(landed).not.toEqual(hex);
    expect(mines(events).map((change) => change.hex)).toEqual([landed]);
  });

  it('fired indirectly lay their mines in the turn they land', () => {
    const battle = battleWith('Thumper', 'FASCAM', {}, 20);
    const hex = targetHex(battle);
    order(battle, hex, 'fascam');
    const { events } = battle.fire([], []);
    expect(bin(events)).toMatch(/fascam/);
    expect(mines(events)).toEqual([]);
    battle.load([6, 6]);
    battle.nextWeaponPhase();
    battle.load([6, 6]);
    battle.nextWeaponPhase();
    const all = battle.session.getSession().events;
    expect(mines(all).map((change) => change.minefield?.density)).toEqual([15]);
  });

  it('stay in their bin on a standard order, and the other way round', () => {
    const standard = battleWith('Sniper', 'FASCAM');
    order(standard, targetHex(standard));
    const { events } = standard.fire([], [6, 6]);
    expect(bin(events)).not.toMatch(/fascam/);
    expect(mines(events)).toEqual([]);

    const without = battleWith('Sniper', 'Copperhead');
    expect(() => order(without, targetHex(without), 'fascam')).toThrow(
      'no gun can fire that',
    );
  });
});

/** The level of the smoke over a hex; 0 without any. */
function smokeAt({ session }: ICatalogBattle, hex: IHexCoordinate) {
  const board = effectiveSessionGrid(
    session.getSession(),
    createMinimalGrid(20),
  );
  return (
    terrainFeaturesAt(board, hex).find(({ type }) => type === TerrainType.Smoke)
      ?.level ?? 0
  );
}

// TWGameManager.java:7164-7195, FireProcessor.java:540-565.
describe('smoke rounds', () => {
  const arrowIV = (from: string, to: string) =>
    JSON.parse(
      JSON.stringify(
        readCatalogUnit('battlemechs/3-succession-wars/experimental/Atlas C 3'),
      ).replaceAll(from, to),
    ) as ReturnType<typeof tubeCarrier>;

  it.each([
    ['Long Tom', tubeCarrier('Long Tom', 'Smoke')],
    ['Sniper', tubeCarrier('Sniper', 'Smoke')],
    ['Thumper', tubeCarrier('Thumper', 'Smoke')],
    ['Clan Arrow IV', arrowIV('CLArrowIVHomingAmmo', 'CLArrowIVSmokeAmmo')],
  ])(
    'of the %s cover seven hexes in heavy smoke and hurt nobody',
    (_gun, file) => {
      const battle = catalogBattle(file, 10);
      const hex = targetHex(battle);
      order(battle, hex, 'smoke');
      const { events } = battle.fire([], [6, 6]);
      expect(bin(events)).toMatch(/smoke/);
      expect(shot(events)).toMatchObject({ round: 'smoke', damage: 0 });
      expect(damage(events)).toEqual([]);
      for (const each of [hex, ...hexNeighbors(hex)])
        expect(smokeAt(battle, each)).toBe(2);
    },
  );

  it('last for three more turns, without Starting Fires', () => {
    const battle = battleWith('Sniper', 'Smoke');
    const hex = targetHex(battle);
    order(battle, hex, 'smoke');
    battle.fire([], [6, 6]);
    const seen = [1, 2, 3, 4].map(() => {
      battle.nextWeaponPhase();
      return smokeAt(battle, hex) > 0;
    });
    expect(seen).toEqual([true, true, true, false]);
  });
});

const PLATOON = 'infantry/foot-ballistic-rifle-hastati-v';
/** What the target took. */
const total = (events: readonly IGameEvent[]) =>
  damage(events)
    .filter(({ unitId }) => unitId === 'target')
    .reduce((sum, hit) => sum + hit.damage, 0);

// AreaEffectHelper.java:573-592, 885-897.
describe('cluster rounds', () => {
  it.each([
    ['Long Tom', 20, 10],
    ['Sniper', 15, 5],
    ['Thumper', 10, 1],
  ] as const)(
    'of the %s do %d points in the hex and %d next to it',
    (gun, inHex, beside) => {
      const direct = battleWith(gun, 'Cluster');
      order(direct, targetHex(direct), 'cluster');
      const { events } = direct.fire([], [6, 6]);
      expect(bin(events)).toMatch(/cluster/);
      expect(shot(events)).toMatchObject({ round: 'cluster', damage: inHex });
      expect(total(events)).toBe(inHex);

      const near = battleWith(gun, 'Cluster');
      const { q, r } = targetHex(near);
      order(near, { q: q + 1, r }, 'cluster');
      expect(total(near.fire([], [6, 6]).events)).toBe(beside);
    },
  );

  it('of the Thumper do not rise a level', () => {
    const weapon = artilleryWeapon('thumper', 'Thumper')!;
    const at = { q: 0, r: 0 };
    const impact = createMinimalGrid(3).hexes.get('0,0')!;
    const levels = shellBlast(blastOfShot(weapon, 10, 'cluster'), at, impact);
    expect(levels.filter(({ level }) => level > impact.elevation)).toEqual([]);
  });

  // A fuel tank shelters like a building (AreaEffectHelper.java:565-566).
  const tank = [
    {
      type: TerrainType.Building,
      level: 1,
      constructionFactor: 90,
      fuelTankElevation: 1,
    },
  ];

  it.each([
    ['woods', 4, (at: IHexCoordinate) => ({ woods: [at] })],
    [
      'buildings',
      2,
      (at: IHexCoordinate) => ({ buildings: [{ ...at, cf: 90 }] }),
    ],
    [
      'a fuel tank hex',
      2,
      (at: IHexCoordinate) => ({ terrain: [{ ...at, features: tank }] }),
    ],
  ] as const)(
    'meet infantry in %s with %d times the damage',
    (_cover, times, setting) => {
      const at = targetHex(battleWith('Thumper', 'Cluster'));
      const battle = catalogBattle(
        tubeCarrier('Thumper', 'Cluster'),
        10,
        PLATOON,
        [],
        setting(at),
      );
      order(battle, { q: at.q + 1, r: at.r }, 'cluster');
      expect(total(battle.fire([], [6, 6]).events)).toBe(times);
    },
  );
});

// AreaEffectHelper.java:553-592, 885-897.
describe('cluster missiles of an Arrow IV', () => {
  const CARRIER = 'vehicles/Testudo Siege Tank';

  /** The tank with only cluster missiles aboard, or only standard ones. */
  function carrier(cluster: boolean): CatalogUnitFile {
    const unit = readCatalogUnit(CARRIER);
    return JSON.parse(
      JSON.stringify(unit).replaceAll(
        /isarrowiv(?:cluster)?ammo/g,
        cluster ? 'isarrowivclusterammo' : 'isarrowivammo',
      ),
    ) as CatalogUnitFile;
  }

  function salvo(
    cluster: boolean,
    target?: string,
    setting?: ICatalogBattleSetting,
  ) {
    const battle = catalogBattle(carrier(cluster), 10, target, [], setting);
    const { q, r } = targetHex(battle);
    order(battle, { q: q + 1, r });
    return battle.fire([], [6, 6]).events;
  }

  it('do what a standard missile does to a machine', () => {
    expect(shot(salvo(true))).toMatchObject({ round: 'cluster', damage: 20 });
    expect(shot(salvo(false)).round).toBeUndefined();
    expect(total(salvo(true))).toBe(total(salvo(false)));
  });

  it('meet infantry in woods as in the open', () => {
    const at = targetHex(catalogBattle(carrier(true), 10));
    const woods = { woods: [at] };
    const inWoods = total(salvo(true, PLATOON, woods));
    expect(inWoods).toBe(total(salvo(true, PLATOON)));
    expect(inWoods).toBeGreaterThan(total(salvo(false, PLATOON, woods)));
  });

  it('land as cluster missiles turns after an indirect shot', () => {
    const battle = catalogBattle(carrier(true), 20);
    order(battle, targetHex(battle));
    battle.fire([], []);
    battle.load([6, 6]);
    battle.nextWeaponPhase();
    battle.load([6, 6]);
    battle.nextWeaponPhase();
    expect(shot(battle.session.getSession().events)).toMatchObject({
      round: 'cluster',
      damage: 20,
    });
  });
});

// AreaEffectHelper.java:593-673, 899-920, TWGameManager.java:32141.
describe('flechette rounds', () => {
  /** Fire at the target's hex, or `off` hexes beside it; every later die is a 1. */
  function flechettes(
    gun: TubeGun,
    source?: string,
    {
      off = 0,
      setting = {},
    }: { off?: number; setting?: ICatalogBattleSetting } = {},
  ) {
    const battle = catalogBattle(
      tubeCarrier(gun, 'Flechette'),
      10,
      source,
      [],
      setting,
    );
    const { q, r } = targetHex(battle);
    order(battle, { q: q + off, r }, 'flechette');
    const { events } = battle.fire([], [6, 6, 1, 1, 1, 1, 1, 1]);
    expect(bin(events)).toMatch(/flechette/);
    return events;
  }

  it.each([
    // Each die is a 1: doubled by the round, and twice again in the open.
    ['Long Tom', 0, 4 * 8],
    ['Long Tom', 1, 2 * 8],
    ['Sniper', 0, 2 * 8],
    ['Sniper', 1, 8],
    ['Thumper', 0, 8],
    ['Thumper', 1, 0],
  ] as const)(
    'of the %s, %d hexes off, roll dice on infantry',
    (gun, off, points) => {
      const troopers = 28;
      expect(total(flechettes(gun, PLATOON, { off }))).toBe(
        Math.min(points, troopers),
      );
    },
  );

  it('leave armored units alone', () => {
    for (const source of [
      undefined,
      'battlearmor/Elemental Battle Armor [AP Gauss](Sqd5)',
      'vehicles/Vedette Medium Tank',
    ]) {
      const events = flechettes('Long Tom', source);
      expect(total(events)).toBe(0);
      expect(of(events, GameEventType.MotiveDamaged)).toEqual([]);
    }
  });

  it('roll for the motive system of a hovercraft and do nothing else', () => {
    const events = flechettes('Long Tom', 'vehicles/Air Car', { off: 1 });
    expect(of(events, GameEventType.MotiveDamaged)).toHaveLength(1);
    expect(total(events)).toBe(0);
  });

  it('hurt a support vehicle with thin armor only in the hex itself', () => {
    const harvester = 'vehicles/Saturn Harvester';
    expect(total(flechettes('Long Tom', harvester))).toBe(4);
    expect(total(flechettes('Long Tom', harvester, { off: 1 }))).toBe(0);
  });

  it('spare a building', () => {
    const at = targetHex(battleWith('Long Tom', 'Flechette'));
    const setting = { buildings: [{ ...at, cf: 40 }] };
    const events = flechettes('Long Tom', undefined, { setting });
    expect(of(events, GameEventType.TerrainChanged)).toEqual([]);
  });
});
