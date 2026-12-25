/**
 * Battle Armor Combat State tests.
 */

import {
  createBattleArmorCombatState,
  getSurvivingTroopers,
  killTrooper,
} from '../state';

function makeState(squadSize = 5, armorPerTrooper = 10) {
  return createBattleArmorCombatState({
    unitId: 'ba-1',
    squadSize,
    armorPointsPerTrooper: armorPerTrooper,
    stealthKind: 'none',
    hasMagneticClamp: false,
    hasVibroClaws: false,
    vibroClawCount: 0,
  });
}

describe('createBattleArmorCombatState', () => {
  it('creates squad of N troopers all alive at full armor', () => {
    const s = makeState(5, 10);
    expect(s.squadSize).toBe(5);
    expect(s.troopers).toHaveLength(5);
    for (const t of s.troopers) {
      expect(t.alive).toBe(true);
      expect(t.armorRemaining).toBe(10);
      expect(t.equipmentDestroyed).toEqual([]);
    }
    expect(s.destroyed).toBe(false);
    expect(s.swarmingUnitId).toBeUndefined();
    expect(s.legAttackCommitted).toBe(false);
    expect(s.mimeticActiveThisTurn).toBe(false);
  });

  it('applies optional construction flags', () => {
    const s = createBattleArmorCombatState({
      unitId: 'ba-clans',
      squadSize: 5,
      armorPointsPerTrooper: 12,
      stealthKind: 'stealth_improved',
      hasMagneticClamp: true,
      hasVibroClaws: true,
      vibroClawCount: 2,
    });
    expect(s.stealthKind).toBe('stealth_improved');
    expect(s.hasMagneticClamp).toBe(true);
    expect(s.hasVibroClaws).toBe(true);
    expect(s.vibroClawCount).toBe(2);
  });
});

describe('getSurvivingTroopers', () => {
  it('counts every alive trooper', () => {
    const s = makeState(5, 10);
    expect(getSurvivingTroopers(s)).toBe(5);
  });

  it('excludes dead troopers', () => {
    const s = killTrooper(killTrooper(makeState(5, 10), 0), 2);
    expect(getSurvivingTroopers(s)).toBe(3);
  });
});

describe('killTrooper', () => {
  it('marks trooper dead, sets armor=0, updates destroyed flag if last', () => {
    let s = makeState(2, 10);
    s = killTrooper(s, 0);
    expect(s.troopers[0].alive).toBe(false);
    expect(s.troopers[0].armorRemaining).toBe(0);
    expect(s.destroyed).toBe(false);
    s = killTrooper(s, 1);
    expect(s.destroyed).toBe(true);
  });

  it('is idempotent on an already-dead trooper', () => {
    const s = killTrooper(makeState(3, 10), 1);
    const s2 = killTrooper(s, 1);
    expect(s).toBe(s2);
  });

  it('ignores out-of-range index', () => {
    const s = makeState(3, 10);
    expect(killTrooper(s, -1)).toBe(s);
    expect(killTrooper(s, 99)).toBe(s);
  });
});
