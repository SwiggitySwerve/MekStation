/**
 * The editor open-and-save projection the comparison reads both sides
 * through, with the real equipment catalog.
 *
 * @spec openspec/specs/unit-comparison/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  diffDesigns,
  toComparableDesign,
} from '@/pages-modules/compare/designDiff';
import { projectEditorSave } from '@/pages-modules/compare/designEditorProjection';
import { readRecordFamily } from '@/pages-modules/compare/recordFamily';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import {
  getEquipmentRegistry,
  resetEquipmentRegistry,
} from '@/services/equipment/EquipmentRegistry';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

type Dict = Record<string, unknown>;

function stock(path: string): Dict {
  return JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units', `${path}.json`),
      'utf8',
    ),
  ) as Dict;
}

const ATLAS = stock('battlemechs/2-star-league/standard/Atlas AS7-D');
const MANTICORE = stock('vehicles/Manticore Heavy Tank');

function mountKeys(save: Dict | undefined): string[] {
  const equipment = (save?.equipment ?? []) as Array<Dict>;
  return equipment.map(
    (entry) => `${String(entry.id)}@${String(entry.location)}`,
  );
}

describe('readRecordFamily', () => {
  it.each<[Dict, ReturnType<typeof readRecordFamily>]>([
    [{ unitType: 'BattleMech' }, { status: 'known', family: 'battlemechs' }],
    [
      { family: 'vehicles', unitType: 'Vehicle' },
      { status: 'known', family: 'vehicles' },
    ],
    [{ family: 'aerospace' }, { status: 'known', family: 'aerospace' }],
    [{}, { status: 'absent' }],
    [{ unitType: 'Starfighter' }, { status: 'absent' }],
    [{ family: 'tanks' }, { status: 'invalid' }],
    [{ family: 'vehicles', unitType: 'BattleMech' }, { status: 'invalid' }],
  ])('reads %j', (record, expected) => {
    expect(readRecordFamily(record)).toEqual(expected);
  });
});

describe('projectEditorSave', () => {
  afterEach(() => resetEquipmentRegistry());

  it('declines while the equipment catalog is not ready', () => {
    expect(getEquipmentRegistry().isReady()).toBe(false);
    expect(projectEditorSave(ATLAS)).toBeUndefined();
  });

  describe('with the catalog ready', () => {
    beforeEach(async () => {
      await getEquipmentRegistry().initialize();
      await getEquipmentLookupService().initialize();
    });

    it('writes a stock BattleMech as its library save, mounts listed by catalog id', () => {
      const save = projectEditorSave(ATLAS);
      expect(save).toBeDefined();
      const keys = mountKeys(save);
      // The stock record names only some mounts; the save lists ammunition too.
      expect(keys.length).toBeGreaterThan(
        (ATLAS.equipment as unknown[]).length,
      );
      expect(keys.some((key) => key.includes('ammo'))).toBe(true);
    });

    it('is stable: projecting its own save again changes no mount', () => {
      const once = projectEditorSave(ATLAS);
      expect(once).toBeDefined();
      expect(mountKeys(projectEditorSave(once as Dict))).toEqual(
        mountKeys(once),
      );
    });

    it('writes a stock vehicle through the vehicle editor', () => {
      const save = projectEditorSave(MANTICORE);
      expect(save).toMatchObject({ family: 'vehicles', unitType: 'Vehicle' });
    });

    it.each([
      ['battlearmor', 'Achileus Light Battle Armor (WoB)(Sqd4)'],
      ['infantry', 'clan-field-gun-point-motorized-ac5-basic'],
      ['protomechs', 'Centaur'],
    ])(
      'compares an untouched %s editor save with its stock original',
      (family, name) => {
        const original = stock(`${family}/${name}`);
        const saved = projectEditorSave(original);
        expect(saved).toMatchObject({
          family,
          smallUnitEditor: expect.any(Object),
        });
        const diff = diffDesigns(
          toComparableDesign({ ...saved, id: 'custom-copy' }, 'Saved copy'),
          toComparableDesign(original, name),
        );
        expect(diff.warnings).toEqual([]);
        expect(diff.stats.filter((row) => row.changed)).toEqual([]);
        expect(diff.armor.filter((row) => row.changed)).toEqual([]);
        expect(diff.equipment).toMatchObject({
          recorded: true,
          added: [],
          removed: [],
        });
        expect(diff.equipment.unchangedCount).toBeGreaterThan(0);
      },
    );

    it.each<[string, Dict]>([
      [
        'a family that disagrees with its unit type',
        { ...MANTICORE, family: 'aerospace' },
      ],
      ['a read-only capital ship', stock('capital/Achilles (2582)')],
      ['no family at all', { ...ATLAS, unitType: undefined }],
    ])('declines %s', (_label, record) => {
      expect(projectEditorSave(record)).toBeUndefined();
    });
  });
});
