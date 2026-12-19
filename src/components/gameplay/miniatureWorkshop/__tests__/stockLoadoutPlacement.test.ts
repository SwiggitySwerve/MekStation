/**
 * The workshop's stock loadout against the unit loader the editor uses, on
 * real catalog records. Facing that a record keeps only in its "(R)" critical
 * cells must reach the miniature.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';

import type { IMiniatureMount } from '../loadout/types';

import { loadStockMounts } from '../stockLoadout';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

const ROOT = join(process.cwd(), 'public/data/units/battlemechs');
const PATHS: Readonly<Record<string, string>> = {
  'atlas-as7-d': '2-star-league/standard/Atlas AS7-D',
  'marauder-mad-3r': '3-succession-wars/standard/Marauder MAD-3R',
  'marauder-mad-3d': '3-succession-wars/standard/Marauder MAD-3D',
  'firestarter-fs9-a': '1-age-of-war/standard/Firestarter FS9-A',
};
const record = (id: string): IRawSerializedUnit =>
  JSON.parse(readFileSync(join(ROOT, `${PATHS[id]}.json`), 'utf8'));

/** Records served in place of the catalog; a test may swap one in. */
const served = new Map<string, unknown>();
const getById = jest.fn(async (id: string) =>
  served.has(id) ? served.get(id) : id in PATHS ? record(id) : null,
);
jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById,
    hasFamily: async () => true,
    invalidateUnit: () => undefined,
  }),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});
beforeEach(() => {
  served.clear();
  getById.mockClear();
});

const live = (raw: IRawSerializedUnit) =>
  new UnitLoaderService().mapToUnitState(parseUnit(raw), true).equipment;

const facing = (mounts: readonly IMiniatureMount[], location: MechLocation) =>
  mounts
    .filter((mount) => mount.location === location)
    .map((mount) => [mount.instanceId, mount.isRearMounted]);

describe('loadStockMounts places what the loader places', () => {
  it.each(Object.keys(PATHS))(
    '%s keeps every editor mount and adds only recorded source fittings',
    async (id) => {
      const mounts = await loadStockMounts(id);
      expect(getById).toHaveBeenCalledWith(id, {
        family: 'battlemechs',
        strict: true,
      });
      const editor = live(record(id));
      const liveMounts = mounts.slice(0, editor.length);
      expect(liveMounts.map((mount) => mount.instanceId)).toEqual(
        editor.map((mount) => mount.instanceId),
      );
      const source = mounts.slice(editor.length);
      // FS9-A preserves three jet cells per side torso outside the editor's
      // equipment. Verify the whole suffix, including the empty cases.
      const jets =
        id === 'firestarter-fs9-a'
          ? [MechLocation.LEFT_TORSO, MechLocation.RIGHT_TORSO].flatMap(
              (location) =>
                [0, 1, 2].map((slot) => ({
                  instanceId: `source:${location}:${slot}`,
                  equipmentId: 'jump-jet-light',
                  location,
                  slots: [slot],
                })),
            )
          : [];
      expect(source).toMatchObject(jets);
      liveMounts.forEach((mount, index) => {
        const twin = editor[index];
        expect(mount).toMatchObject({
          equipmentId: twin.equipmentId,
          name: twin.name,
          category: twin.category,
          location: twin.location,
        });
        if (mount.isRearMounted !== undefined)
          expect(mount.isRearMounted).toBe(twin.isRearMounted);
      });
    },
  );

  it('turns the Atlas AS7-D center torso lasers to the rear from "(R)" cells', async () => {
    const mounts = await loadStockMounts('atlas-as7-d');
    expect(facing(mounts, MechLocation.CENTER_TORSO)).toEqual([
      ['mount:Center Torso:medium-laser:0', true],
      ['mount:Center Torso:medium-laser:1', true],
    ]);
    expect(
      facing(
        mounts.filter((mount) => mount.equipmentId === 'medium-laser'),
        MechLocation.LEFT_ARM,
      ),
    ).toEqual([['mount:Left Arm:medium-laser:0', false]]);
    // Internals the loader recovers from cells come with it.
    expect(mounts.map((mount) => mount.instanceId)).toContain(
      'mount:recovered:single-heat-sink:Left Arm@4',
    );
  });

  it('keeps the Firestarter FS9-A one front and one rear center torso flamer', async () => {
    const center = (await loadStockMounts('firestarter-fs9-a')).filter(
      (mount) =>
        mount.location === MechLocation.CENTER_TORSO &&
        mount.equipmentId === 'flamer',
    );
    expect(center.map((mount) => mount.isRearMounted).sort()).toEqual([
      false,
      true,
    ]);
  });

  it('names the Marauder MAD-3R weapons and faces them forward', async () => {
    const weapons = (await loadStockMounts('marauder-mad-3r')).filter(
      (mount) =>
        mount.category === EquipmentCategory.ENERGY_WEAPON ||
        mount.category === EquipmentCategory.BALLISTIC_WEAPON,
    );
    expect(
      weapons.map((mount) => [
        mount.instanceId,
        mount.name,
        mount.isRearMounted,
      ]),
    ).toEqual([
      ['mount:Left Arm:ppc:0', 'PPC', false],
      ['mount:Left Arm:medium-laser:0', 'Medium Laser', false],
      ['mount:Right Arm:ppc:0', 'PPC', false],
      ['mount:Right Arm:medium-laser:0', 'Medium Laser', false],
      ['mount:Right Torso:ac-5:0', 'AC/5', false],
    ]);
  });

  it('keeps the MAD-3D right torso large laser distinct from the MAD-3R', async () => {
    const torso = facing(
      (await loadStockMounts('marauder-mad-3d')).filter(
        (mount) => mount.category === EquipmentCategory.ENERGY_WEAPON,
      ),
      MechLocation.RIGHT_TORSO,
    );
    expect(torso).toEqual([['mount:Right Torso:large-laser:0', false]]);
  });

  it('keeps an explicit front facing over a "(R)" cell', async () => {
    const raw = record('atlas-as7-d');
    served.set('atlas-as7-d', {
      ...raw,
      equipment: (raw.equipment ?? []).map((entry, index) =>
        index === 5 ? { ...entry, isRearMounted: false } : entry,
      ),
    });
    const mounts = await loadStockMounts('atlas-as7-d');
    expect(facing(mounts, MechLocation.CENTER_TORSO)).toEqual([
      ['mount:Center Torso:medium-laser:0', false],
      ['mount:Center Torso:medium-laser:1', true],
    ]);
  });

  it('claims no location or facing for an unallocated entry', async () => {
    const raw = record('marauder-mad-3r');
    served.set('marauder-mad-3r', {
      ...raw,
      equipment: [
        ...(raw.equipment ?? []),
        { id: 'small-laser', location: 'Unallocated' },
      ],
    });
    const mounts = await loadStockMounts('marauder-mad-3r');
    const loose = mounts.filter((mount) => mount.equipmentId === 'small-laser');
    expect(loose).toHaveLength(1);
    expect(loose[0].location).toBeUndefined();
    expect(loose[0].isRearMounted).toBeUndefined();
    expect(loose[0].name).toBe('Small Laser');
  });

  it("reports the loader's own error for a record it rejects", async () => {
    served.set('marauder-mad-3r', {
      ...record('marauder-mad-3r'),
      equipment: 'none',
    });
    await expect(loadStockMounts('marauder-mad-3r')).rejects.toThrow(
      'Invalid unit definition "marauder-mad-3r"',
    );
  });

  it('names an unknown part by its id', async () => {
    const raw = record('marauder-mad-3r');
    served.set('marauder-mad-3r', {
      ...raw,
      equipment: [
        ...(raw.equipment ?? []),
        { id: 'mystery-part', location: 'RIGHT_TORSO' },
      ],
    });
    const mounts = await loadStockMounts('marauder-mad-3r');
    expect(
      mounts.find((mount) => mount.equipmentId === 'mystery-part'),
    ).toMatchObject({
      instanceId: 'mount:Right Torso:mystery-part:0',
      name: 'mystery-part',
      location: MechLocation.RIGHT_TORSO,
    });
  });
});
