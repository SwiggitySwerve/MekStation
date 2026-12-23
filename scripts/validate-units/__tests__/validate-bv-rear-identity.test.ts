import type { UnitData } from '../../../packages/engine/src/utils/construction/validate-bv-types';

import { buildMechBVWeapons } from '../../../packages/engine/src/utils/construction/mechBV/weaponInputs';
import { scanCrits } from '../../../packages/engine/src/utils/construction/validate-bv-crit-scan';
import { countCritWeaponMounts } from '../../../packages/engine/src/utils/construction/validate-bv-crit-weapon-mounts';

const unit: UnitData = {
  id: 'marked-weapon-identity',
  chassis: 'Test',
  model: 'Marked mounts',
  unitType: 'BattleMech',
  configuration: 'Biped',
  techBase: 'INNER_SPHERE',
  tonnage: 50,
  engine: { type: 'FUSION', rating: 200 },
  gyro: { type: 'STANDARD' },
  cockpit: 'STANDARD',
  structure: { type: 'STANDARD' },
  armor: { type: 'STANDARD', allocation: { HEAD: 9 } },
  heatSinks: { type: 'SINGLE', count: 10 },
  movement: { walk: 4, jump: 0 },
  equipment: [],
};

function mounted(input: UnitData) {
  return buildMechBVWeapons(input, scanCrits(input), []).weapons;
}

// MtfFile.java:1015-1023,1062-1063 (48fcb2f64): rear state belongs to the
// resolved mounted equipment, not another weapon whose name contains it.
it.each(['R', 'T'])(
  'keeps a medium-laser (%s) marker off ER medium lasers',
  (marker) => {
    const weapons = mounted({
      ...unit,
      equipment: ['er-medium-laser', 'er-medium-laser', 'medium-laser'].map(
        (id) => ({ id, location: 'LEFT_TORSO' }),
      ),
      criticalSlots: {
        LEFT_TORSO: [
          'ISERMediumLaser',
          'ISERMediumLaser',
          `Medium Laser (${marker})`,
        ],
      },
    });
    expect(
      weapons.filter((w) => w.rear || w.isTurret).map((w) => w.id),
    ).toEqual(['medium-laser']);
  },
);

it('resolves CLMG rear slots to the machine-gun family', () => {
  const weapons = mounted({
    ...unit,
    techBase: 'CLAN',
    equipment: Array.from({ length: 2 }, () => ({
      id: 'machine-gun',
      location: 'RIGHT_TORSO',
    })),
    criticalSlots: { RIGHT_TORSO: ['CLMG (OMNIPOD)', 'CLMG (R) (OMNIPOD)'] },
  });
  expect(weapons.filter((w) => w.rear)).toHaveLength(1);
});

it('pre-consumes an explicit rear mount without marking a front copy', () => {
  const weapons = mounted({
    ...unit,
    equipment: [
      { id: 'medium-laser', location: 'LEFT_TORSO (R)' },
      { id: 'medium-laser', location: 'LEFT_TORSO' },
      { id: 'er-medium-laser', location: 'LEFT_TORSO' },
    ],
    criticalSlots: {
      LEFT_TORSO: ['Medium Laser (R)', 'Medium Laser', 'ISERMediumLaser'],
    },
  });
  expect(weapons.filter((w) => w.rear)).toHaveLength(1);
});

it('counts adjacent one-slot Clan large lasers as distinct rear mounts', () => {
  const counts = countCritWeaponMounts({
    ...unit,
    techBase: 'CLAN',
    equipment: [
      { id: 'er-large-laser', location: 'RIGHT_TORSO' },
      { id: 'er-large-laser', location: 'RIGHT_TORSO' },
      { id: 'er-ppc', location: 'LEFT_ARM' },
      { id: 'er-ppc', location: 'RIGHT_ARM' },
    ],
    criticalSlots: {
      RIGHT_TORSO: ['CLERLargeLaser (R)', 'CLERLargeLaser (R)'],
    },
  });
  expect([...counts.rearWeaponCountByLoc.get('RIGHT_TORSO')!.values()]).toEqual(
    [2],
  );
});

it('retains the prototype prefix/suffix alias on Excalibur rear mounts', () => {
  const weapons = mounted({
    ...unit,
    equipment: [
      { id: 'prototype-er-small-laser', location: 'CENTER_TORSO' },
      { id: 'ppc', location: 'LEFT_TORSO' },
    ],
    criticalSlots: { CENTER_TORSO: ['CLERSmallLaserPrototype (R)'] },
  });
  expect(weapons.find((w) => w.name === 'prototype-er-small-laser')?.rear).toBe(
    true,
  );
});

// A generic MTF list has two entries of the same family. Match the resolved
// mount before determining the stronger side (MtfFile.java:1014-1021,1052,
// MekBVCalculator.java:385-398, BVCalculator.java:690-699 at 48fcb2f64).
it.each([
  ['CLERMediumLaser (R)', 'ISERMediumLaser', 108, 'rear'],
  ['CLERMediumLaser (T)', 'ISERMediumLaser', 108, 'isTurret'],
  ['ISERMediumLaser (R)', 'CLERMediumLaser', 62, 'rear'],
  ['ISERMediumLaser (T)', 'CLERMediumLaser', 62, 'isTurret'],
] as const)('applies %s to its own tech base', (marked, other, bv, flag) => {
  const weapons = mounted({
    ...unit,
    techBase: 'MIXED',
    equipment: ['er-medium-laser', 'er-medium-laser', 'large-laser'].map(
      (id) => ({ id, location: 'LEFT_TORSO' }),
    ),
    criticalSlots: {
      LEFT_TORSO: [other, marked, 'ISLargeLaser', 'ISLargeLaser'],
    },
  });
  expect(weapons.map((w) => w.bv).sort((a, b) => a - b)).toEqual([
    62, 108, 123,
  ]);
  expect(weapons.filter((w) => w[flag]).map((w) => w.bv)).toEqual([bv]);
});

it('keeps a saved Clan turret marker off its IS sibling in the same location', () => {
  const weapons = mounted({
    ...unit,
    techBase: 'MIXED',
    equipment: ['er-medium-laser', 'clan-er-medium-laser'].map((id) => ({
      id,
      location: 'Right Torso',
    })),
    criticalSlots: {
      'Right Torso': ['ER Medium Laser', 'ER Medium Laser (Clan) (T)'],
    },
  });
  expect(weapons.filter((w) => w.isTurret).map((w) => w.name)).toEqual([
    'clan-er-medium-laser',
  ]);
});

// The native cell and the summary id share one catalog record, despite
// the CL prefix (48fcb2f64, PrototypeRL15.java:55-57,65-67,74).
it('does not split a shared prototype turret by its native prefix', () => {
  const weapons = mounted({
    ...unit,
    techBase: 'MIXED',
    equipment: [
      { id: 'clrocketlauncher15prototype-registry', location: 'RIGHT_TORSO' },
    ],
    criticalSlots: {
      RIGHT_TORSO: Array<string>(2).fill('CLRocketLauncher15Prototype (T)'),
    },
  });
  expect(weapons.map((w) => w.isTurret)).toEqual([true]);
});

// ISSRT6.java:55-68, CLSRT6.java:62-75 (48fcb2f64). Both have BV 59,
// so a total cannot verify the turret's identity or the two-slot group.
it('reserves the two IS SRT cells for one turret beside a Clan launcher', () => {
  const weapons = mounted({
    ...unit,
    techBase: 'MIXED',
    equipment: ['srt6', 'srt-6-registry'].map((id) => ({
      id,
      location: 'RIGHT_TORSO',
    })),
    criticalSlots: {
      RIGHT_TORSO: ['CLSRT6', 'SRT 6 (T)', 'SRT 6 (T)'],
    },
  });
  expect(weapons.filter((w) => w.isTurret).map((w) => w.name)).toEqual([
    'srt-6-registry',
  ]);
});
