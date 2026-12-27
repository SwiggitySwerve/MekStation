/**
 * Per-change smoke test for wire-real-weapon-data.
 *
 * Asserts that declaring and resolving an attack carries each weapon's own
 * damage and heat through the event stream, from the values written here —
 * no more `?? 5` damage and `?? 3` heat fallbacks, and no more
 * `weapons.length * 3` heat approximation.
 *
 * Fixture: Hunchback-style attacker firing AC/20 + 2 Medium Lasers
 * (damage 20/5/5, heat 7/3/3 = 13 total).
 */

import { describe, it, expect } from '@jest/globals';

import {
  GameEventType,
  GameSide,
  type IAttackDeclaredPayload,
  type IAttackResolvedPayload,
  type IGameEvent,
  type IGameUnit,
  RangeBracket,
  WeaponCategory,
} from '@/types/gameplay';
import { Facing } from '@/types/gameplay';
import { declareAttack, resolveAllAttacks } from '@/utils/gameplay/gameSession';

import { mockDiceRoller } from './diceRoller.test-helpers';
import {
  marauder,
  mediumLaser,
  stationaryWeaponPhase,
  wireConfig,
} from './wireSession.test-helpers';

const config = wireConfig();

const units: IGameUnit[] = [
  {
    id: 'hbk',
    name: 'Hunchback HBK-4G',
    side: GameSide.Player,
    unitRef: 'hbk-4g',
    pilotRef: 'pilot-1',
    gunnery: 4,
    piloting: 5,
    // Seed the AC/20 bin so the weapon can fire (wire-ammo-consumption
    // now rejects ammo-weapon attempts with no matching non-empty bin).
    ammoConstruction: [
      {
        binId: 'bin-ac20-1',
        // Must match the weapon's `weaponName` (used by consumeAmmo as
        // the matching key). The AC/20 below is named 'AC/20'.
        weaponType: 'AC/20',
        location: 'rt',
        maxRounds: 5,
        damagePerRound: 20,
        isExplosive: true,
      },
    ],
  },
  marauder(),
];

const hunchbackWeapons = [
  {
    weaponId: 'ac20-1',
    weaponName: 'AC/20',
    damage: 20,
    heat: 7,
    category: WeaponCategory.BALLISTIC,
    minRange: 0,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
  },
  mediumLaser('ml-1'),
  mediumLaser('ml-2'),
];

function setupAttackPhase() {
  // Units 3 hexes apart: short range for the AC/20 and the lasers.
  return stationaryWeaponPhase(config, units, [
    [{ q: 0, r: 0 }, Facing.North],
    [{ q: 0, r: -3 }, Facing.South],
  ]);
}

function declareHunchbackAttack() {
  return declareAttack(
    setupAttackPhase(),
    'hbk',
    'marauder',
    hunchbackWeapons,
    4,
    RangeBracket.Short,
  );
}

describe('wire-real-weapon-data — smoke test (Hunchback fixture)', () => {
  it('AttackDeclared payload carries real damage + heat + range for every weapon', () => {
    const session = declareHunchbackAttack();

    const declared = session.events.find(
      (e: IGameEvent) => e.type === GameEventType.AttackDeclared,
    );
    const payload = declared!.payload as IAttackDeclaredPayload;

    expect(payload.weaponAttacks).toHaveLength(3);

    const byId = new Map(
      (payload.weaponAttacks ?? []).map((w) => [w.weaponId, w]),
    );
    expect(byId.get('ac20-1')?.damage).toBe(20);
    expect(byId.get('ac20-1')?.heat).toBe(7);
    expect(byId.get('ml-1')?.damage).toBe(5);
    expect(byId.get('ml-1')?.heat).toBe(3);
    expect(byId.get('ml-2')?.damage).toBe(5);
    expect(byId.get('ml-2')?.heat).toBe(3);
  });

  it('AttackResolved payloads carry real per-weapon damage + heat (not ?? 5 / ?? 3)', () => {
    let session = declareHunchbackAttack();

    // Guarantee hits: roll 10 (beats TN 4) for all attack-rolls; arbitrary
    // dice for hit-location rolls (value doesn't matter for this assertion).
    const roller = mockDiceRoller([
      { dice: [5, 5], total: 10 }, // AC/20 attack roll → hit
      { dice: [3, 4], total: 7 }, // AC/20 hit-location roll
      { dice: [5, 5], total: 10 }, // ML-1 attack roll
      { dice: [3, 4], total: 7 }, // ML-1 location
      { dice: [5, 5], total: 10 }, // ML-2 attack roll
      { dice: [3, 4], total: 7 }, // ML-2 location
    ]);

    session = resolveAllAttacks(session, roller);

    const resolved = session.events.filter(
      (e: IGameEvent) => e.type === GameEventType.AttackResolved,
    );
    expect(resolved).toHaveLength(3);

    const byWeapon = new Map(
      resolved.map((e) => {
        const p = e.payload as IAttackResolvedPayload;
        return [p.weaponId, p];
      }),
    );

    // Damage and heat should both come from the catalog.
    expect(byWeapon.get('ac20-1')?.heat).toBe(7);
    expect(byWeapon.get('ml-1')?.heat).toBe(3);
    expect(byWeapon.get('ml-2')?.heat).toBe(3);

    const ac20Damage = byWeapon.get('ac20-1')?.damage;
    expect(ac20Damage).toBe(20);
    expect(byWeapon.get('ml-1')?.damage).toBe(5);
  });
});
