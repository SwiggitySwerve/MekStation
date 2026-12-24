import type { IEquipmentItem } from '@/types/equipment';

import { exportBattleArmorUnit } from '@/services/conversion/BlkExportBattleArmor';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import {
  BattleArmorChassisType,
  type IBattleArmor,
  type IBattleArmorMountedEquipment,
} from '@/types/unit/PersonnelInterfaces';
import {
  createBattleArmorMountedEquipment,
  createDefaultBattleArmorState,
  type BattleArmorState,
} from '@/unit-editor/battleArmorState';

import {
  battleArmorWeaponLimits,
  validateBattleArmorSourceCriticals,
  validateBattleArmorUnitCriticals,
} from '../sourceCritical';

const { BODY, LEFT_ARM, RIGHT_ARM, TURRET, SQUAD } = BattleArmorLocation;
const LASER = 'ISBASmallLaser';
const AP_MOUNT = 'BAAPMount';

/** An editor-added mount, built as the store's `addEquipment` builds it. */
function mount(
  equipmentId: string,
  location: BattleArmorLocation,
  index: number,
): IBattleArmorMountedEquipment {
  return createBattleArmorMountedEquipment(
    { id: equipmentId, name: equipmentId } as IEquipmentItem,
    `mount-${index}`,
    location,
  );
}

function state(
  mounts: readonly (readonly [string, BattleArmorLocation])[],
  patch: Partial<BattleArmorState> = {},
): BattleArmorState {
  return {
    ...createDefaultBattleArmorState({ chassis: 'Limits', model: 'T' }),
    equipment: mounts.map(([id, location], i) => mount(id, location, i)),
    ...patch,
  };
}

const quad = { chassisType: BattleArmorChassisType.QUAD };

function row(
  location: BattleArmorLocation,
  antiMek: readonly [number, number],
  antiPersonnel: readonly [number, number],
) {
  return {
    location,
    antiMek: { used: antiMek[0], max: antiMek[1] },
    antiPersonnel: { used: antiPersonnel[0], max: antiPersonnel[1] },
  };
}

/** Body, Left Arm and Right Arm places the validation says are over a limit. */
function overPlaces(
  issues: ReturnType<typeof validateBattleArmorUnitCriticals>['issues'],
  code: 'am-weapon-limit' | 'ap-weapon-limit',
): string[] {
  const places = { BODY, LA: LEFT_ARM, RA: RIGHT_ARM, TU: TURRET, NONE: SQUAD };
  return Array.from(
    new Set(
      issues
        .filter((issue) => issue.code === code)
        .map((issue) => places[issue.mountLoc ?? 'NONE']),
    ),
  ).sort();
}

function expectAgreement(
  subject: BattleArmorState,
  issues: ReturnType<typeof validateBattleArmorUnitCriticals>['issues'],
) {
  const rows = battleArmorWeaponLimits(subject);
  for (const [code, key] of [
    ['am-weapon-limit', 'antiMek'],
    ['ap-weapon-limit', 'antiPersonnel'],
  ] as const) {
    expect(
      rows
        .filter((r) => r[key].used > r[key].max)
        .map((r) => r.location)
        .sort(),
    ).toEqual(overPlaces(issues, code));
  }
}

const overLimit = [
  [LASER, BODY],
  [LASER, BODY],
  [LASER, BODY],
  [LASER, LEFT_ARM],
  [LASER, LEFT_ARM],
  [LASER, RIGHT_ARM],
  [AP_MOUNT, RIGHT_ARM],
  [AP_MOUNT, RIGHT_ARM],
] as const;

describe('battleArmorWeaponLimits (BattleArmor.java:1716-1759)', () => {
  it('lists Body and both arms of an empty biped', () => {
    expect(battleArmorWeaponLimits(state([]))).toEqual([
      row(BODY, [0, 2], [0, 2]),
      row(LEFT_ARM, [0, 1], [0, 2]),
      row(RIGHT_ARM, [0, 1], [0, 2]),
    ]);
  });

  it('allows one AP mount beside an anti-Mek weapon on an arm, two without', () => {
    expect(
      battleArmorWeaponLimits(
        state([
          [LASER, BODY],
          [LASER, LEFT_ARM],
          [AP_MOUNT, LEFT_ARM],
          [AP_MOUNT, RIGHT_ARM],
        ]),
      ),
    ).toEqual([
      row(BODY, [1, 2], [0, 2]),
      row(LEFT_ARM, [1, 1], [1, 1]),
      row(RIGHT_ARM, [0, 1], [1, 2]),
    ]);
  });

  it('lists only Body on a quad without a turret', () => {
    expect(battleArmorWeaponLimits(state([[LASER, BODY]], quad))).toEqual([
      row(BODY, [1, 4], [0, 4]),
    ]);
  });

  it('counts turret mounts against the Body allowance (TestBattleArmor.java:879-883)', () => {
    const subject = state(
      [
        [LASER, BODY],
        [LASER, TURRET],
        [LASER, TURRET],
        [AP_MOUNT, TURRET],
      ],
      { ...quad, hasTurretMount: true, turretSize: 4 },
    );
    expect(battleArmorWeaponLimits(subject)).toEqual([
      row(BODY, [3, 4], [1, 4]),
      row(TURRET, [2, 4], [1, 4]),
    ]);
  });

  it('counts no place for a mount left on Squad', () => {
    expect(battleArmorWeaponLimits(state([[LASER, SQUAD]], quad))).toEqual([
      row(BODY, [0, 4], [0, 4]),
    ]);
  });

  it('shows the counts over the limit', () => {
    expect(battleArmorWeaponLimits(state(overLimit))).toEqual([
      row(BODY, [3, 2], [0, 2]),
      row(LEFT_ARM, [2, 1], [0, 1]),
      row(RIGHT_ARM, [1, 1], [2, 1]),
    ]);
  });

  it('agrees with the unit validation on the same state', () => {
    const subject = state(overLimit);
    const { issues } = validateBattleArmorUnitCriticals({
      ...subject,
      baWeightClass: subject.weightClass,
    } as unknown as IBattleArmor);
    expect(overPlaces(issues, 'am-weapon-limit')).toEqual(
      [BODY, LEFT_ARM].sort(),
    );
    expectAgreement(subject, issues);
  });

  it('shows the worst trooper of a library unit and agrees with its BLK', () => {
    // A loaded unit keeps the entity block in `unitLocation`; the suit place is
    // only in `location`.
    const subject = state([]);
    subject.equipment = (
      [
        ['Squad', LEFT_ARM],
        ['Trooper 2', LEFT_ARM],
        ['Trooper 3', BODY],
      ] as const
    ).map(([unitLocation, location], i) => ({
      ...mount(LASER, location, i),
      unitLocation,
    }));
    expect(battleArmorWeaponLimits(subject)).toEqual([
      row(BODY, [1, 2], [0, 2]),
      row(LEFT_ARM, [2, 1], [0, 1]),
      row(RIGHT_ARM, [0, 1], [0, 2]),
    ]);

    const exported = exportBattleArmorUnit(subject);
    if (!exported.success) throw new Error(exported.errors.join('; '));
    const parsed = new BlkParserService().parse(exported.content ?? '');
    if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
    const { issues } = validateBattleArmorSourceCriticals(parsed.data.document);
    expect(overPlaces(issues, 'am-weapon-limit')).toEqual([LEFT_ARM]);
    expectAgreement(subject, issues);
  });
});
