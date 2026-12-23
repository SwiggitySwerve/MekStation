/**
 * A fresh Battle Armor definition opens with each mount on its suit location
 * and with its AP flags, whether the definition is a catalog row (locations as
 * fields) or a raw-BLK import (locations as line tokens in the squad block).
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `BLKBattleArmorFile.java:197-236`: the first of `:Body`, `:LA`, `:RA`, `:TU`
 *   sets the mount location and is removed; `:DWP`, `:SSWM`, `:APM`, `:Shots<n>#`
 *   and `:SIZE:` are read the same way.
 * - `BLKBattleArmorFile.java:278-289`: an AP mount or armored glove takes the
 *   next `:APM` weapon; `:APM` on the mount item itself is not a flag.
 * - `BLKFile.java:1030-1037,1505-1527` writes the same tokens back.
 *
 * @spec openspec/changes/complete-designer-journey/specs/unit-services/spec.md
 */
import fs from 'fs';

import type { IUnitContract } from '@/types/contracts';

import { exportBattleArmorUnit } from '@/services/conversion/BlkExportBattleArmor';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { battleArmorEditorSchema } from '@/types/unit/SmallUnitSerialization';

import { importBLKDefinition } from '../../importBLKDefinition';
import { mapBattleArmorDefinitionToState } from '../smallUnitDefinitionMapper';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));

const ACHILEUS =
  'public/data/units/battlearmor/Achileus Light Battle Armor (WoB)(Sqd4).json';

function catalog(): IUnitContract {
  return {
    ...JSON.parse(fs.readFileSync(ACHILEUS, 'utf8')),
    family: 'battlearmor',
  } as IUnitContract;
}

/** A catalog row with raw-BLK mount rows in place of its own. */
function rawImport(
  equipment: readonly Record<string, unknown>[],
  overrides: Partial<IUnitContract> = {},
): IUnitContract {
  return {
    ...catalog(),
    hasAntiPersonnelMount: false,
    equipment,
    ...overrides,
  } as unknown as IUnitContract;
}

const squad = (line: string, extra: Record<string, unknown> = {}) => ({
  id: line,
  name: line,
  location: 'SQUAD',
  unitLocation: 'Squad',
  isAPMMounted: false,
  ...extra,
});

function mounts(definition: IUnitContract) {
  return mapBattleArmorDefinitionToState(definition).equipment.map((m) => ({
    equipmentId: m.equipmentId,
    name: m.name,
    location: m.location,
    unitLocation: m.unitLocation,
    isAPMount: m.isAPMount,
    isTurretMounted: m.isTurretMounted,
  }));
}

describe('raw-BLK mount lines open on their suit locations', () => {
  it('reopens a written catalog suit with the mounts and AP flags it was saved with', async () => {
    const fresh = mapBattleArmorDefinitionToState(catalog());
    const written = exportBattleArmorUnit(fresh);
    if (!written.success || !written.content)
      throw new Error(written.errors.join('; '));
    // The file places every mount by line token inside <Squad Equipment>.
    expect(written.content).toContain('InfantryAssaultRifle:APM:LA');
    const imported = await importBLKDefinition(written.content);
    if (!imported.success) throw new Error(JSON.stringify(imported.error));
    const reopened = mapBattleArmorDefinitionToState(
      imported.data.definition as unknown as IUnitContract,
    );
    const facts = (state: typeof fresh) =>
      state.equipment.map((m) => [
        m.equipmentId,
        m.location,
        m.unitLocation,
        m.isAPMount,
        m.isTurretMounted,
      ]);
    expect(facts(reopened)).toEqual(facts(fresh));
    expect(reopened.hasAPMount).toBe(true);
    expect(reopened.weightPerTrooper).toBe(fresh.weightPerTrooper);
  });

  it('moves location and AP tokens into fields and keeps every other qualifier', () => {
    expect(
      mounts(
        rawImport([
          squad('BAAPMount:LA'),
          squad('InfantryAssaultRifle:APM:LA'),
          squad('ISSmallLaser:DWP:SSWM:Body'),
          squad('ISBASRM2Ammo:DWP:RA:Shots4#'),
          squad('BACargoLifter:TU:SIZE:0.5'),
          squad('ISBAMG:RA', { unitLocation: 'Trooper 2' }),
        ]),
      ),
    ).toEqual([
      expect.objectContaining({
        equipmentId: 'BAAPMount',
        name: 'BAAPMount',
        location: BattleArmorLocation.LEFT_ARM,
        isAPMount: false,
      }),
      expect.objectContaining({
        equipmentId: 'InfantryAssaultRifle',
        name: 'InfantryAssaultRifle',
        location: BattleArmorLocation.LEFT_ARM,
        isAPMount: true,
      }),
      expect.objectContaining({
        equipmentId: 'ISSmallLaser:DWP:SSWM',
        location: BattleArmorLocation.BODY,
        isAPMount: false,
      }),
      expect.objectContaining({
        equipmentId: 'ISBASRM2Ammo:DWP:Shots4#',
        location: BattleArmorLocation.RIGHT_ARM,
      }),
      expect.objectContaining({
        equipmentId: 'BACargoLifter:SIZE:0.5',
        location: BattleArmorLocation.TURRET,
        isTurretMounted: true,
      }),
      expect.objectContaining({
        equipmentId: 'ISBAMG',
        location: BattleArmorLocation.RIGHT_ARM,
        unitLocation: 'Trooper 2',
      }),
    ]);
  });

  it('reads the first location token in Java order and leaves the rest on the line', () => {
    expect(mounts(rawImport([squad('ISBAMG:LA:Body')]))[0]).toMatchObject({
      equipmentId: 'ISBAMG:LA',
      location: BattleArmorLocation.BODY,
    });
  });

  it('leaves slotless lines, catalog rows and an AP mount item’s own :APM alone', () => {
    const [slotless, row, apItem] = mounts(
      rawImport([
        {
          id: 'BAJumpJet:Body',
          name: 'BAJumpJet:Body',
          location: 'NONE',
          unitLocation: 'NONE',
        },
        {
          id: 'isbamg',
          name: 'ISBAMG',
          location: 'LEFT_ARM',
          unitLocation: 'Squad',
          isAPMMounted: true,
        },
        squad('BAAPMount:APM:LA'),
      ]),
    );
    // BLKFile.java:425-475 loads slotless lines with no suit location.
    expect(slotless).toMatchObject({
      equipmentId: 'BAJumpJet:Body',
      location: BattleArmorLocation.SQUAD,
      isAPMount: false,
    });
    expect(row).toMatchObject({
      equipmentId: 'ISBAMG',
      location: BattleArmorLocation.LEFT_ARM,
      isAPMount: true,
    });
    // BLKBattleArmorFile.java:278-283: the AP mount takes no :APM flag itself.
    expect(apItem).toMatchObject({
      equipmentId: 'BAAPMount:APM',
      location: BattleArmorLocation.LEFT_ARM,
      isAPMount: false,
    });
  });
});

describe('the AP mount flag follows the mounted items', () => {
  it.each([
    ['an AP mount', 'BAAPMount:LA'],
    ['an armored glove', 'BAArmoredGlove:RA'],
  ])('is set by %s', (_label, line) => {
    expect(
      mapBattleArmorDefinitionToState(rawImport([squad(line)])).hasAPMount,
    ).toBe(true);
  });

  it('stays off without one and keeps a saved flag without one', () => {
    expect(
      mapBattleArmorDefinitionToState(
        rawImport([squad('BABasicManipulator:LA')]),
      ).hasAPMount,
    ).toBe(false);
    expect(
      mapBattleArmorDefinitionToState(
        rawImport([squad('ISBAMG:RA')], { hasAntiPersonnelMount: true }),
      ).hasAPMount,
    ).toBe(true);
  });
});

describe('saved editor snapshots open as saved', () => {
  it('keeps a snapshot mount line and Squad location untouched', () => {
    const state = mapBattleArmorDefinitionToState(catalog());
    const editor = battleArmorEditorSchema.parse({
      ...state,
      hasAPMount: false,
      equipment: [
        {
          ...state.equipment[1],
          equipmentId: 'InfantryAssaultRifle:APM:LA',
          name: 'InfantryAssaultRifle:APM:LA',
          location: BattleArmorLocation.SQUAD,
          isAPMount: false,
        },
      ],
    });
    const reopened = mapBattleArmorDefinitionToState({
      ...catalog(),
      smallUnitEditor: editor,
    } as unknown as IUnitContract);
    expect(reopened.hasAPMount).toBe(false);
    expect(reopened.equipment[0]).toMatchObject({
      equipmentId: 'InfantryAssaultRifle:APM:LA',
      location: BattleArmorLocation.SQUAD,
      isAPMount: false,
    });
  });
});
