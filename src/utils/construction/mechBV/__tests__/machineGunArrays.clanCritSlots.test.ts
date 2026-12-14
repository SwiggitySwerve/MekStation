import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { WeaponEntry } from '../../../../../scripts/validate-bv-calculator-weapons';
import type { UnitData } from '../../../../../scripts/validate-bv-types';

import { calculateUnitBV } from '../calculator';
import { applyMechMachineGunArrays } from '../machineGunArrays';

function loadStock(relPath: string): UnitData {
  return JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units/battlemechs', relPath),
      'utf8',
    ),
  ) as UnitData;
}

function makeGun(name: string, location = 'LEFT_ARM', bv = 5): WeaponEntry {
  return {
    id: name,
    name,
    heat: 0,
    bv,
    rear: false,
    hasAES: false,
    isDirectFire: false,
    location,
  };
}

function armUnit(
  equipment: UnitData['equipment'],
  slots: (string | null)[],
): Pick<UnitData, 'equipment' | 'criticalSlots'> {
  return {
    equipment,
    criticalSlots: { LEFT_ARM: slots },
  };
}

// Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
// MekFileParser.java:895-948 links contiguous F_MG critical slots of matching
// rack size (stopping at the first non-qualifying slot once non-empty) and only
// runs the weapon-list fallback when zero guns linked via critical slots.
// BVCalculator.java:807-816 scales linked base BV by unrounded 0.67.
describe('applyMechMachineGunArrays Clan display-name critical slots', () => {
  it('preserves 3+3 array linking on stock Black Lanner F after Clan display-name spelling', () => {
    const stock = loadStock('6-dark-age/advanced/Black Lanner F.json');
    const stockRes = calculateUnitBV(stock, stock.id);
    const stockArrays = (stockRes.breakdown?.weaponMountBV ?? []).filter(
      (m) => m.name === 'light-machine-gun-array',
    );
    expect(stockArrays.map((m) => m.bv)).toEqual([10.05, 10.05]);

    const savedSpelling: UnitData = {
      ...stock,
      equipment: stock.equipment.map((eq) =>
        eq.id === 'light-machine-gun'
          ? { ...eq, id: 'clan-light-machine-gun' }
          : eq.id === 'light-machine-gun-array'
            ? { ...eq, id: 'lmga' }
            : eq,
      ),
      criticalSlots: {
        ...stock.criticalSlots,
        LEFT_ARM: (stock.criticalSlots?.LEFT_ARM ?? []).map((slot) =>
          slot === 'CLLightMG (OMNIPOD)'
            ? 'Light Machine Gun (Clan)'
            : slot === 'CLLMGA (OMNIPOD)'
              ? 'Light Machine Gun Array'
              : slot,
        ),
      },
    };
    const savedRes = calculateUnitBV(savedSpelling, 'black-lanner-f-saved');
    const savedArrays = (savedRes.breakdown?.weaponMountBV ?? []).filter(
      (m) => m.name === 'lmga',
    );
    expect(savedArrays.map((m) => m.bv)).toEqual([10.05, 10.05]);
    expect(savedRes.bv).toBe(stockRes.bv);
  });

  it('preserves 3+3 arm array linking on stock Linebacker I after Clan display-name spelling', () => {
    const stock = loadStock('6-dark-age/advanced/Linebacker I.json');
    const stockRes = calculateUnitBV(stock, stock.id);
    const stockArrays = (stockRes.breakdown?.weaponMountBV ?? []).filter(
      (m) => m.name === 'machine-gun-array',
    );
    expect(stockArrays.map((m) => m.bv)).toEqual([
      10.05, 10.05, 10.05, 10.05, 13.4, 13.4,
    ]);

    const rewriteSlots = (slots: (string | null)[] = []) =>
      slots.map((slot) =>
        slot === 'CLMG (OMNIPOD)'
          ? 'Machine Gun (Clan)'
          : slot === 'CLMGA (OMNIPOD)'
            ? 'Machine Gun Array'
            : slot,
      );
    const savedSpelling: UnitData = {
      ...stock,
      equipment: stock.equipment.map((eq) =>
        eq.id === 'machine-gun'
          ? { ...eq, id: 'clan-machine-gun' }
          : eq.id === 'machine-gun-array'
            ? { ...eq, id: 'mga' }
            : eq,
      ),
      criticalSlots: {
        ...stock.criticalSlots,
        LEFT_ARM: rewriteSlots(stock.criticalSlots?.LEFT_ARM),
        RIGHT_ARM: rewriteSlots(stock.criticalSlots?.RIGHT_ARM),
        LEFT_TORSO: rewriteSlots(stock.criticalSlots?.LEFT_TORSO),
        RIGHT_TORSO: rewriteSlots(stock.criticalSlots?.RIGHT_TORSO),
      },
    };
    const savedRes = calculateUnitBV(savedSpelling, 'linebacker-i-saved');
    const savedArrays = (savedRes.breakdown?.weaponMountBV ?? []).filter(
      (m) => m.name === 'mga',
    );
    expect(savedArrays.map((m) => m.bv)).toEqual([
      10.05, 10.05, 10.05, 10.05, 13.4, 13.4,
    ]);
    expect(savedRes.bv).toBe(stockRes.bv);
  });

  it.each([
    ['Heat Sink', 'clan-machine-gun', 'Machine Gun (Clan)', 'mga'],
    ['Clan Ferro-Fibrous', 'clan-machine-gun', 'Machine Gun (Clan)', 'mga'],
    [null, 'clan-machine-gun', 'Machine Gun (Clan)', 'mga'],
    ['Machine Gun Array', 'clan-machine-gun', 'Machine Gun (Clan)', 'mga'],
    ['Heat Sink', 'clan-light-machine-gun', 'Light Machine Gun (Clan)', 'lmga'],
    [
      'Light Machine Gun Array',
      'clan-light-machine-gun',
      'Light Machine Gun (Clan)',
      'lmga',
    ],
  ] as const)(
    'stops linking at synthetic blocker %p between Clan display-name guns (%s)',
    (blocker, gunId, gunSlot, arrayId) => {
      const weapons = Array.from({ length: 4 }, () => makeGun(gunId));
      applyMechMachineGunArrays(
        armUnit(
          [{ id: arrayId, location: 'LEFT_ARM' }],
          [
            'Shoulder',
            'Upper Arm Actuator',
            gunSlot,
            gunSlot,
            blocker,
            gunSlot,
            gunSlot,
            'Machine Gun Array',
          ],
        ),
        weapons,
      );
      expect(weapons).toHaveLength(5);
      expect(weapons[4].bv).toBeCloseTo(10 * 0.67, 8);
    },
  );

  it('recognizes saved Clan MG display names with mount annotations (R), (T), (OMNIPOD), (ARMORED)', () => {
    const weapons = Array.from({ length: 4 }, () =>
      makeGun('clan-machine-gun'),
    );
    applyMechMachineGunArrays(
      armUnit(
        [{ id: 'mga', location: 'LEFT_ARM' }],
        [
          'Shoulder',
          'Machine Gun (Clan) (R)',
          'Machine Gun (Clan) (T) (ARMORED)',
          'Heat Sink',
          'Machine Gun (Clan) (OMNIPOD)',
          'Machine Gun (Clan) (R) (T) (ARMORED)',
          'Machine Gun Array',
        ],
      ),
      weapons,
    );
    expect(weapons).toHaveLength(5);
    expect(weapons[4].bv).toBeCloseTo(10 * 0.67, 8);
  });

  it('treats a different-caliber Clan MG critical slot as a blocker', () => {
    const weapons = [
      makeGun('clan-machine-gun'),
      makeGun('clan-machine-gun'),
      makeGun('clan-light-machine-gun'),
      makeGun('clan-machine-gun'),
    ];
    applyMechMachineGunArrays(
      armUnit(
        [{ id: 'mga', location: 'LEFT_ARM' }],
        [
          'Shoulder',
          'Machine Gun (Clan)',
          'Machine Gun (Clan)',
          'Light Machine Gun (Clan)',
          'Machine Gun (Clan)',
          'Machine Gun Array',
        ],
      ),
      weapons,
    );
    expect(weapons).toHaveLength(5);
    expect(weapons[4].bv).toBeCloseTo(10 * 0.67, 8);
  });

  it.each([
    'Machine Gun Ammo',
    'Machine Gun Ammo (Clan)',
    'Machine Gun Ammo [Full]',
    'Machine Gun Ammo [Half]',
    'Light Machine Gun Ammo [Full]',
    'Light Machine Gun Ammo [Half]',
    'Heavy Machine Gun Ammo [Full]',
    'Clan Machine Gun Ammo - Full (OMNIPOD)',
    'Clan Light Machine Gun Ammo - Half (OMNIPOD)',
    'IS Ammo MG - Full',
    'IS Machine Gun Ammo - Half',
    'MG Ammo',
    'Light MG Ammo',
    'Heavy MG Ammo',
  ])(
    'keeps ammunition slot %s as a blocker, never a linked gun',
    (ammoSlot) => {
      // Only 2 real guns exist, separated by the ammo slot. If ammo were
      // misclassified as a gun, slot 2 would consume the second mount and link
      // 2 guns (6.7) instead of breaking at 1 gun (3.35).
      const weapons = [
        makeGun('clan-machine-gun'),
        makeGun('clan-machine-gun'),
      ];
      applyMechMachineGunArrays(
        armUnit(
          [{ id: 'mga', location: 'LEFT_ARM' }],
          [
            'Shoulder',
            'Machine Gun (Clan)',
            ammoSlot,
            'Machine Gun (Clan)',
            'Machine Gun Array',
          ],
        ),
        weapons,
      );
      expect(weapons).toHaveLength(3);
      expect(weapons[2].bv).toBeCloseTo(5 * 0.67, 8);
    },
  );

  it.each([
    'Machine Gun (Medium)',
    'Machine Gun (Light)',
    'Machine Gun (Heavy)',
    'Machine Gun (Bearhunter AC)',
    'Machine Gun (Bearhunter ACi)',
    'Machine Gun (Portable)',
    'Machine Gun (Semi-Portable)',
    'Machine Gun (Support)',
    'Submachine Gun',
    'Gauss Submachine Gun',
    'Prototype Machine Gun',
    'Rapid Fire Machine Gun',
  ])(
    'keeps non-Mech / other MG variant slot %s as a blocker, never a linked gun',
    (variantSlot) => {
      const weapons = [
        makeGun('clan-machine-gun'),
        makeGun('clan-machine-gun'),
      ];
      applyMechMachineGunArrays(
        armUnit(
          [{ id: 'mga', location: 'LEFT_ARM' }],
          [
            'Shoulder',
            'Machine Gun (Clan)',
            variantSlot,
            'Machine Gun (Clan)',
            'Machine Gun Array',
          ],
        ),
        weapons,
      );
      expect(weapons).toHaveLength(3);
      expect(weapons[2].bv).toBeCloseTo(5 * 0.67, 8);
    },
  );
});
