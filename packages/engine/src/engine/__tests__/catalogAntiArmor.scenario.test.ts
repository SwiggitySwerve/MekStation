/**
 * Anti-armor (Acid, AX) SRMs, Total Warfare rules (MegaMek 48fcb2f64a1b): -2
 * on the cluster roll (TWRulesAmmo.java:106-108), 3 damage a missile against
 * ferro-fibrous and the like, half as much again against a platoon
 * (TWDamageManager.java:3313-3336).
 */
import type { IAIUnitState } from '@/simulation/ai/types';
import type { IDamageAppliedPayload, IGameEvent, IHex } from '@/types/gameplay';

import { damageAgainst } from '@/simulation/ai/AIWeaponDamage';
import {
  buildScenario,
  runPhase,
  ScriptedAttackAI,
  SequenceRandom,
} from '@/simulation/runner/__tests__/weaponAttackIndirectFire.test-helpers';
import { GameEventType, TerrainType } from '@/types/gameplay';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** The Atlas with its SRM rounds swapped, as a saved design names them. */
function withRounds(name: string): CatalogUnitFile {
  const unit = readCatalogUnit(ATLAS);
  return {
    ...unit,
    criticalSlots: Object.fromEntries(
      Object.entries(unit.criticalSlots ?? {}).map(([location, slots]) => [
        location,
        slots.map((slot) => (slot === 'IS Ammo SRM-6' ? name : slot)),
      ]),
    ),
  } as CatalogUnitFile;
}

const ACID = 'SRM 6 Acid Ammo';

/** The Atlas in armor of this type. */
function armored(type: string): CatalogUnitFile {
  const unit = readCatalogUnit(ATLAS);
  return {
    ...unit,
    armor: { ...(unit.armor as object), type },
  } as unknown as CatalogUnitFile;
}

const srmOf = (battle: ICatalogBattle) =>
  battle.attacker.weapons.find((w) => /SRM 6/.test(w.name))!;

const damageTo = (events: readonly IGameEvent[]) =>
  events
    .filter((event) => event.type === GameEventType.DamageApplied)
    .map((event) => event.payload as IDamageAppliedPayload)
    .filter((payload) => payload.unitId !== 'attacker');

/** Armor and structure points the hits took off the target. */
function lost(battle: ICatalogBattle, events: readonly IGameEvent[]): number {
  const unit = battle.session.getSession().currentState.units.target;
  const left = new Map(damageTo(events).map((hit) => [hit.location, hit]));
  return [...left].reduce(
    (sum, [location, hit]) =>
      sum +
      (battle.target.armor[location] ?? 0) -
      hit.armorRemaining +
      (battle.target.structure[location.replace(/_rear$/, '')] ??
        unit.structure[location] ??
        0) -
      hit.structureRemaining,
    0,
  );
}

/** An attack roll of 12 and a cluster roll of 11; location dice follow. */
function fireSrm(
  rounds: CatalogUnitFile | string,
  target: CatalogUnitFile | string,
) {
  const battle = catalogBattle(rounds, 3, target);
  const { events } = battle.fire([srmOf(battle).id], [6, 6, 6, 5]);
  return { battle, events, lost: () => lost(battle, events) };
}

describe('anti-armor SRMs', () => {
  it('seeds the bin from the catalog record', () => {
    const battle = catalogBattle(withRounds(ACID), 3);
    const bins = Object.values(
      battle.session.getSession().currentState.units.attacker.ammoState!,
    );
    const acid = bins.filter((bin) => bin.munition === 'anti-armor');

    expect(acid.map((bin) => [bin.weaponType, bin.maxRounds])).toEqual([
      ['srm-6', 7],
    ]);
  });

  it('takes 2 off the cluster roll', () => {
    // 11 puts six SRMs of six on target, 9 five.
    expect(damageTo(fireSrm(ATLAS, ATLAS).events)).toHaveLength(6);
    expect(damageTo(fireSrm(withRounds(ACID), ATLAS).events)).toHaveLength(5);
  });

  it.each(['FERRO_FIBROUS', 'FERRO_LAMELLOR', 'REFLECTIVE', 'COMMERCIAL'])(
    'does 3 a missile to %s armor',
    (type) => {
      const shot = fireSrm(withRounds(ACID), armored(type));

      expect(shot.lost()).toBe(15);
    },
  );

  it('does ordinary damage to standard armor', () => {
    expect(fireSrm(withRounds(ACID), ATLAS).lost()).toBe(10);
  });

  it('does 3 a missile to a vehicle in ferro-fibrous armor', () => {
    const file = catalogUnitFiles('vehicles').find((name) => {
      const unit = readCatalogUnit(name) as unknown as {
        armor?: { type?: string };
        motionType?: string;
      };
      return (
        unit.armor?.type === 'FERRO_FIBROUS' && unit.motionType === 'Tracked'
      );
    })!;
    const shot = fireSrm(withRounds(ACID), file);
    const hits = damageTo(shot.events);

    expect(hits.length).toBeGreaterThan(0);
    expect(shot.lost()).toBe(3 * hits.length);
  });

  it('kills half as many troopers again in a platoon', () => {
    const file = 'infantry/clan-foot-point-flamer';
    const troopers = (rounds: CatalogUnitFile | string) =>
      damageTo(fireSrm(rounds, file).events).reduce(
        (sum, hit) => sum + hit.damage,
        0,
      );

    // A six-rack does ceil(12 / 5) = 3 points, doubled in the open and halved
    // by this point's damage divisor of 2.
    expect(troopers(ATLAS)).toBe(3);
    // ceil(3 * 1.5) = 5, doubled and halved.
    expect(troopers(withRounds(ACID))).toBe(5);
  });

  it('takes 2 off the cluster roll of a shot at a building', () => {
    const damage = (rounds: CatalogUnitFile | string) => {
      const battle = catalogBattle(rounds, 3);
      const from =
        battle.session.getSession().currentState.units.attacker.position;
      const hex = { q: from.q, r: from.r - 2 };
      const hexes = battle.session.getGrid().hexes as Map<string, IHex>;
      hexes.set(`${hex.q},${hex.r}`, {
        ...hexes.get(`${hex.q},${hex.r}`)!,
        terrain: terrainStringFromFeatures([
          {
            type: TerrainType.Building,
            level: 1,
            buildingId: 'depot',
            constructionFactor: 40,
          },
        ]),
      });
      battle.session.applyHexAttack({
        attackerId: 'attacker',
        hex,
        targetKind: 'building',
        weaponIds: [srmOf(battle).id],
      });
      battle.load([6, 6, 6, 5]);
      battle.session.advancePhase();
      return battle.session
        .getSession()
        .events.filter((e) => e.type === GameEventType.HexAttackResolved)
        .map((e) => (e.payload as { damage: number }).damage);
    };

    expect(damage(ATLAS)).toEqual([12]);
    expect(damage(withRounds(ACID))).toEqual([10]);
  });

  it('does the same in the simulator', () => {
    const battle = catalogBattle(withRounds(ACID), 3);
    const { ammoState } =
      battle.session.getSession().currentState.units.attacker;
    const launcher = srmOf(battle);
    const scene = buildScenario({
      includeSpotter: false,
      attackerWeapon: launcher,
      attackerOverrides: { ammoState: { ...ammoState } },
    });
    const target = {
      ...scene.state.units['opponent-1'],
      position: { q: 3, r: 0 },
    };
    const state = {
      ...scene.state,
      units: {
        ...scene.state.units,
        'opponent-1': {
          ...target,
          armorTypeByLocation: Object.fromEntries(
            Object.keys(target.armor).map((key) => [key, 'FERRO_LAMELLOR']),
          ),
        },
      },
    };

    const events = runPhase({
      ...scene,
      state,
      botPlayer: new ScriptedAttackAI(launcher.id),
      random: new SequenceRandom([6, 6, 6, 5]),
    });
    const hits = events
      .filter((event) => event.type === GameEventType.DamageApplied)
      .map((event) => event.payload as IDamageAppliedPayload);

    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((hit) => hit.phaseDamage === 3)).toBe(true);
  });
});

describe('anti-armor SRMs, the computer player', () => {
  const target = (type: string) =>
    ({
      unitId: 'target',
      estimatedShotContext: {
        unit: { armorTypeByLocation: { center_torso: type } },
        terrainUnit: {},
      },
    }) as unknown as IAIUnitState;

  it('counts the lost missiles and the eaten armor', () => {
    const estimate = (rounds: CatalogUnitFile | string, armor: string) => {
      const battle = catalogBattle(rounds, 3);
      const { ammoState } =
        battle.session.getSession().currentState.units.attacker;
      return damageAgainst(srmOf(battle), target(armor), { ammoState });
    };
    const onStandard = estimate(withRounds(ACID), 'STANDARD');

    expect(estimate(ATLAS, 'STANDARD')).toBe(12);
    expect(onStandard).toBeLessThan(12);
    expect(estimate(withRounds(ACID), 'FERRO_LAMELLOR')).toBeCloseTo(
      onStandard * 1.5,
    );
  });
});
