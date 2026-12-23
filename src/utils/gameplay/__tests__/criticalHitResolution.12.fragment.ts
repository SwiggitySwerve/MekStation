import {
  ArmorTypeEnum,
  DEFAULT_COMPONENT_DAMAGE,
  makeDiceRoller,
  buildDefaultCriticalSlotManifest,
  processTAC,
  resolveCriticalHits,
} from './criticalHitResolution.test-helpers';

/**
 * MegaMek 48fcb2f64 TWGameManager.criticalEntity never looks at the armor:
 * special armor acts on the damage and on the roll modifier instead
 * (TWDamageManager.java:3482-3745, covered by specialArmorDamage.test.ts).
 */
describe.each([
  undefined,
  ArmorTypeEnum.STANDARD,
  ArmorTypeEnum.HARDENED,
  ArmorTypeEnum.FERRO_LAMELLOR,
])('critical hits with %s armor', (armorType) => {
  const manifest = buildDefaultCriticalSlotManifest();

  it('scores two criticals on a roll of 10', () => {
    const result = resolveCriticalHits(
      'unit-1',
      'center_torso',
      manifest,
      DEFAULT_COMPONENT_DAMAGE,
      makeDiceRoller([5, 5, 1, 2]),
      undefined,
      armorType,
    );

    expect(result.hits).toHaveLength(2);
  });

  it('allows a through-armor critical', () => {
    const result = processTAC(
      'unit-1',
      'center_torso',
      manifest,
      DEFAULT_COMPONENT_DAMAGE,
      makeDiceRoller([4, 4, 1]),
      armorType,
    );

    expect(result.hits).toHaveLength(1);
  });
});
