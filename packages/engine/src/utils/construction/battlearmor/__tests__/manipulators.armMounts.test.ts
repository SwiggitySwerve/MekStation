import { battleArmorArmManipulators } from '../manipulators';

// BattleArmor.getManipulator (BattleArmor.java:1820-1828) and
// BLKBattleArmorFile.loadEquipment (BLKBattleArmorFile.java:213-255), pin 48fcb2f64.
const arms = (lines: string[]) =>
  battleArmorArmManipulators(
    lines.map((equipmentId) => ({ equipmentId, unitLocation: 'Point' })),
  );

describe('battleArmorArmManipulators', () => {
  it('takes the first manipulator mount in each arm, not the first mount', () => {
    expect(
      arms([
        'BAAPMount:LA',
        'InfantryAssaultRifle:APM',
        'BABasicManipulator:LA',
        'BABattleClaw:LA',
        'BAHeavyBattleClaw:RA',
        'BABasicManipulator:RA',
      ]),
    ).toEqual({ leftArm: 'BABasicManipulator', rightArm: 'BAHeavyBattleClaw' });
  });

  it('has no manipulator for slotless, body or turret mounts', () => {
    expect(
      arms(['BABattleClaw', 'BABattleClaw:Body:LA', 'BABattleClaw:TU']),
    ).toEqual({ leftArm: null, rightArm: null });
  });

  it('ignores slotless lines, which Java mounts at LOC_NONE (BLKFile.java:431-469)', () => {
    expect(
      battleArmorArmManipulators([
        { equipmentId: 'BABattleClaw:LA', unitLocation: 'NONE' },
        { equipmentId: 'BABasicManipulator:LA', unitLocation: 'Point' },
      ]),
    ).toEqual({ leftArm: 'BABasicManipulator', rightArm: null });
  });

  it('strips only the first location tag, so a second one spoils the name', () => {
    expect(arms(['BABattleClaw:LA:RA'])).toEqual({
      leftArm: null,
      rightArm: null,
    });
  });

  it('resolves aliases and display names case-insensitively to internal names', () => {
    expect(
      arms([
        'heavy battle claw (w/ magnets):LA',
        'BA Manipulator Adaptation [Heavy Vibro-Claw]:RA',
      ]),
    ).toEqual({
      leftArm: 'BAHeavyBattleClawMagnets',
      rightArm: 'BAHeavyBattleClawVibro',
    });
  });

  it('strips mount qualifiers before the lookup', () => {
    expect(
      arms(['BACargoLifter:LA:SIZE:0.5', 'BAArmoredGlove:RA:DWP:SSWM']),
    ).toEqual({ leftArm: 'BACargoLifter', rightArm: 'BAArmoredGlove' });
  });

  it('keeps unknown names and unsupported qualifiers out', () => {
    expect(
      arms(['BAModularEquipmentAdaptor:LA', 'BABattleClaw:Foo:RA']),
    ).toEqual({ leftArm: null, rightArm: null });
  });
});
