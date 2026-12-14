import type { IRawSerializedUnit } from '../types';

import { resolveMechFailedEquipment } from '../mtfFailedEquipment';

const legacy: IRawSerializedUnit = {
  id: 'legacy-grid',
  chassis: 'Legacy',
  techBase: 'INNER_SPHERE',
  tonnage: 50,
  criticalSlots: {
    'Left Arm': ['Shoulder', 'Upper Arm', 'Lower Arm', 'Hand'],
    RA: ['Shoulder', 'Upper Arm', null, null],
    LEFT_LEG: ['Hip', 'Upper Leg', 'Lower Leg', 'Foot'],
    'Center Leg': ['Hip', 'Upper Leg', 'Lower Leg', 'Foot'],
    'Front Right Leg': ['Hip', 'Upper Leg', 'Lower Leg', 'Foot'],
  },
};

// MekStation portable labels predate the native actuator suffix.
// MegaMek 48fcb2f64 MtfFile.java:911-941,953-1003,1189-1203.
it('recognizes short editor names only in their own fixed limb slots', () => {
  expect(resolveMechFailedEquipment(legacy)).toEqual([]);
  const wrong = {
    ...legacy,
    criticalSlots: {
      'Left Torso': ['Hand'],
      'Right Arm': [null, 'Upper Arm', 'Foot', 'Handheld Device'],
      'Left Leg': [null, 'Upper Leg', 'Lower Arm', 'Foot'],
      Unknown: ['Lower Leg'],
    },
  };
  expect(resolveMechFailedEquipment(wrong)).toEqual([
    'Hand',
    'Foot',
    'Handheld Device',
    'Lower Arm',
    'Lower Leg',
  ]);
});

it('retains missing equipment next to legacy labels and does not rewrite the saved grid', () => {
  const grid = {
    ...legacy,
    criticalSlots: {
      ...legacy.criticalSlots,
      'Right Leg': [
        'Hip',
        'Upper Leg',
        'Lower Leg',
        'Foot (ARMORED)',
        'No Such Part',
      ],
    },
    noCritLines: ['Unknown Module:HD'],
  };
  const before = JSON.stringify(grid);
  expect(resolveMechFailedEquipment(grid)).toEqual([
    'No Such Part',
    'Unknown Module',
  ]);
  expect(JSON.stringify(grid)).toBe(before);
});

it('keeps the native MTF spelling and no-crit checks separate from editor labels', () => {
  const native = {
    ...legacy,
    criticalSlots: {
      'Left Arm': ['Shoulder', 'Upper Arm Actuator', 'Lower Arm', 'Hand'],
    },
    mtfSource: { text: 'TechBase:Inner Sphere\nnocrit:Foot:RA' },
  };
  expect(resolveMechFailedEquipment(native)).toEqual([
    'Lower Arm',
    'Hand',
    'Foot',
  ]);
});
