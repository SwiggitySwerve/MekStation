/**
 * 'Mech Mortars from the catalog. MegaMek 48fcb2f64a1b: shells of 2 points on
 * the cluster table (MekMortarHandler.java:78-140), +3 fired straight at the
 * target, +2 without a spotter (ComputeToHit.java:1711-1722), and no terrain in
 * the way of a lobbed shell (ComputeToHit.java:472, ComputeTerrainMods.java:
 * 176-191).
 */
import type {
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
  IAttackResolvedPayload,
  IDamageAppliedPayload,
  IGameEvent,
  IToHitModifier,
} from '@/types/gameplay';

import {
  buildScenario,
  makeBlockedGrid,
  makeClearGrid,
  makeHex,
  runPhase,
  ScriptedAttackAI,
  SequenceRandom,
} from '@/simulation/runner/__tests__/weaponAttackIndirectFire.test-helpers';
import { GameEventType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { projectCommittedAttack } from '@/utils/gameplay/combatProjection.committedAttack';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
  type ICatalogBattleSetting,
} from './catalogBattle';

/** Three Mech Mortar 8 and their shaped-charge rounds. */
const OSTEON = 'battlemechs/5-civil-war/standard/Osteon A';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const PLATOON = 'infantry/foot-platoon-rifle';

/** Two Clan Mech Mortar 4 and their shaped-charge rounds. */
const ANTLION = 'battlemechs/6-dark-age/standard/Antlion LK-3D';

/** Heavy woods that block the line of a battle at 8 hexes. */
const WOODS = [
  { q: -2, r: 1 },
  { q: -2, r: 2 },
];

const payloads = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events
    .filter((event) => event.type === type)
    .map(({ payload }) => payload as T);

const mortarOf = ({ attacker }: ICatalogBattle) =>
  attacker.weapons.find(({ name }) => /Mortar \d/.test(name))!.id;

const named = (modifiers: readonly IToHitModifier[], name: string) =>
  modifiers.find((modifier) => modifier.name === name)?.value;

const names = (modifiers: readonly { name: string }[]) =>
  modifiers.map(({ name }) => name);

/** One mortar fires; what was declared, rolled and hit. */
function fireMortar(battle: ICatalogBattle, dice: readonly number[]) {
  const id = mortarOf(battle);
  const { events } = battle.fire([id], dice);
  const [declared] = payloads<IAttackDeclaredPayload>(
    events,
    GameEventType.AttackDeclared,
  );
  const [resolved] = payloads<IAttackResolvedPayload>(
    events,
    GameEventType.AttackResolved,
  );
  return {
    modifiers: declared?.weaponAttacks?.[0]?.modifiers ?? declared?.modifiers,
    resolved,
    hits: payloads<IDamageAppliedPayload>(
      events,
      GameEventType.DamageApplied,
    ).map(({ damage }) => damage),
    refused: payloads<IAttackInvalidPayload>(
      events,
      GameEventType.AttackInvalid,
    ),
  };
}

/** The number the map shows for these weapons of the attacker. */
function shown(battle: ICatalogBattle, ids: readonly string[]) {
  const session = battle.session.getSession();
  const { units } = session.currentState;
  return projectCommittedAttack({
    input: {
      session,
      grid: createRecoveredGridFromSession(session),
      attackerId: battle.attacker.id,
      targetId: battle.target.id,
    },
    weaponAttacks: buildWeaponAttacks(
      [...ids],
      battle.attacker.weapons,
      battle.attacker.id,
      undefined,
      { attackerUnit: units[battle.attacker.id] },
    ),
    targetHex: units[battle.target.id].position,
  });
}

const battleWith = (setting: ICatalogBattleSetting = {}) =>
  catalogBattle(OSTEON, 8, undefined, [], setting);

describe("'Mech Mortar 8, direct fire", () => {
  it('rolls its shells on the cluster table, each for 2 in a place of its own', () => {
    // A 7 on the table lands 5 of 8.
    const { hits, resolved } = fireMortar(battleWith(), [6, 6, 3, 4]);
    expect(resolved).toMatchObject({ hit: true, damage: 10 });
    expect(hits).toEqual([2, 2, 2, 2, 2]);
  });

  it('pays 3 more, in the preview too', () => {
    const battle = battleWith();
    const option = shown(battle, [mortarOf(battle)]);
    const { modifiers, resolved } = fireMortar(battle, [6, 6]);
    expect(named(modifiers, 'Direct Mortar Shot')).toBe(3);
    expect(option?.toHitNumber).toBe(resolved.toHitNumber);
  });
});

describe("'Mech Mortar 8 without a line to its target", () => {
  const targetHex = () => {
    const battle = battleWith();
    return battle.session.getSession().currentState.units.target.position;
  };

  it('lobs without a spotter for 3, whatever the terrain', () => {
    const battle = battleWith({ woods: [...WOODS, targetHex()] });
    const option = shown(battle, [mortarOf(battle)]);
    const { modifiers, resolved } = fireMortar(battle, [6, 6]);
    expect(resolved.hit).toBe(true);
    expect(named(modifiers, 'Indirect fire')).toBe(3);
    expect(names(modifiers)).not.toContain('Direct Mortar Shot');
    expect(names(modifiers).filter((name) => /terrain/i.test(name))).toEqual(
      [],
    );
    expect(option?.toHitNumber).toBe(resolved.toHitNumber);
  });

  it('pays 1 with a friend that stands still and spots', () => {
    const battle = battleWith({ woods: WOODS, friend: ATLAS });
    battle.nextWeaponPhase();
    const { modifiers } = fireMortar(battle, [6, 6]);
    expect(named(modifiers, 'Indirect fire')).toBe(1);
  });

  it('gives its line to no launcher of the same volley', () => {
    const unit = readCatalogUnit(OSTEON);
    const withLrm: CatalogUnitFile = {
      ...unit,
      equipment: [
        ...(unit.equipment ?? []),
        { id: 'clan-lrm-5', location: 'RIGHT_ARM' },
      ],
      criticalSlots: {
        ...unit.criticalSlots,
        LEFT_LEG: [
          ...(unit.criticalSlots?.LEFT_LEG ?? []).slice(0, 4),
          'Clan Ammo LRM-5',
        ],
      },
    } as CatalogUnitFile;
    const battle = catalogBattle(withLrm, 8, undefined, [], { woods: WOODS });
    const mortar = mortarOf(battle);
    const lrm = battle.attacker.weapons.find(({ name }) => /LRM/.test(name))!;
    expect(shown(battle, [mortar, lrm.id])?.weaponIdsAvailable).toEqual([
      mortar,
    ]);
    const { events } = battle.fire([lrm.id, mortar], [6, 6]);
    const fired = payloads<IAttackResolvedPayload>(
      events,
      GameEventType.AttackResolved,
    ).map(({ weaponId }) => weaponId);
    expect(fired).not.toContain(lrm.id);
  });
});

it('counts its shells, not their damage, against a platoon', () => {
  const { resolved } = fireMortar(catalogBattle(OSTEON, 8, PLATOON), [6, 6]);
  // 8 shells / 5, rounded up; the platoon stands in the open.
  expect(resolved.hit).toBe(true);
  expect(resolved.damage).toBe(4);
});

describe("'Mech Mortar 8 in the simulator", () => {
  const weapon = battleWith().attacker.weapons.find(({ name }) =>
    /Mortar 8/.test(name),
  )!;
  const run = (blocked: boolean) => {
    const grid = blocked ? makeBlockedGrid() : makeClearGrid();
    const hexes = new Map(grid.hexes);
    hexes.set('10,0', makeHex(10, 0, TerrainType.HeavyWoods));
    const scene = buildScenario({
      includeSpotter: false,
      attackerWeapon: weapon,
    });
    const [declared] = payloads<IAttackDeclaredPayload>(
      runPhase({
        ...scene,
        grid: { ...grid, hexes },
        botPlayer: new ScriptedAttackAI(weapon.id),
        random: new SequenceRandom([6, 6, 3, 4]),
      }),
      GameEventType.AttackDeclared,
    );
    return declared.modifiers;
  };

  it('has the same numbers', () => {
    expect(named(run(false), 'Direct Mortar Shot')).toBe(3);
    const lobbed = run(true);
    expect(named(lobbed, 'Indirect fire')).toBe(3);
    expect(names(lobbed).filter((name) => /terrain/i.test(name))).toEqual([]);
  });
});

// One ammunition type per size, whoever built the gun or the round
// (AmmoType.java:17147-17156).
describe.each([1, 2, 4, 8])("the rounds of the 'Mech Mortar %d", (size) => {
  const ROUNDS = ['IS Ammo SC', 'Clan Ammo SC', 'IS Ammo SG'];
  it.each(['IS', 'Clan'].flatMap((gun) => ROUNDS.map((round) => [gun, round])))(
    'an %s mortar fires %s, 2 points a shell',
    (gun, round) => {
      const unit = JSON.parse(
        JSON.stringify(readCatalogUnit(ANTLION))
          .replaceAll('Clan Mech Mortar-4', `${gun} Mech Mortar-${size}`)
          .replaceAll('"mech-mortar-4"', `"mech-mortar-${size}"`)
          .replaceAll('Clan Ammo SC Mortar-4', `${round} Mortar-${size}`),
      ) as CatalogUnitFile;
      const { resolved, hits, refused } = fireMortar(
        catalogBattle(unit, 8),
        [6, 6, 6, 6],
      );
      expect(refused).toEqual([]);
      expect(resolved?.ammoBinId).toContain(
        `${round.toLowerCase().replaceAll(' ', '-')}-mortar-${size}`,
      );
      expect(hits).toEqual(Array(size).fill(2));
    },
  );
});
