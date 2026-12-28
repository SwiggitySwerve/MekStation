/**
 * Full, location-aware workshop stock lists for the artist gallery.
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { EquipmentCategory as C } from '@/types/equipment/EquipmentCategory';
import { MechConfiguration as Config } from '@/types/unit/BattleMechInterfaces';

import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { stockMounts } from '../mounts/checks';

// jsdom normally fetches these files. Keep the real registry and unit loader.
jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.mock('../mounts/checks', () => ({
  stockMounts: jest.fn(
    jest.requireActual<typeof import('../mounts/checks')>('../mounts/checks')
      .stockMounts,
  ),
}));

const laser: IMiniatureMount = {
  instanceId: 'one',
  name: 'Medium Laser',
  equipmentId: 'medium-laser',
  category: C.ENERGY_WEAPON,
  location: L.CENTER_TORSO,
  isRearMounted: false,
};

describe('gallery roster validation', () => {
  it('keeps both rear Atlas lasers and distinct front/rear Centurion twins in source slot order', async () => {
    for (const [id, expected] of [
      ['atlas-as7-d', [true, true]],
      ['centurion-cn9-a', [false, true]],
    ] as const) {
      const { loadout: mounts, unresolved } = await readGalleryRoster(
        id,
        Config.BIPED,
      );
      expect(unresolved).toEqual([]);
      const twins = mounts.filter(
        (m) =>
          m.location === L.CENTER_TORSO && weaponModuleStyle(m) === 'laser.s2',
      );
      expect(twins.map((m) => m.isRearMounted)).toEqual(expected);
      expect(twins.map((m) => m.slots)).toEqual([[10], [11]]);
      expect(new Set(twins.map((m) => m.instanceId)).size).toBe(2);
    }
  }, 60_000);

  it('counts a lone TAG as a weapon like the game does, though the gallery draws none for it', async () => {
    for (const [id, configuration] of [
      ['celerity-clr-03-o', Config.QUAD],
      ['ostscout-ott-7k', Config.BIPED],
    ] as const) {
      const roster = await readGalleryRoster(id, configuration);
      // The game's roster is not empty, so the manifest does not list it.
      expect(rosterStatus(roster, false)).toMatchObject({
        weapons: [],
        requested: 0,
        disagreement: false,
      });
      expect(rosterStatus(roster, true).disagreement).toBe(true);
    }
  }, 60_000);

  it('keeps the canonical Quad, QuadVee and Tripod equipment with the actual limb names', async () => {
    const { loadout: antlion } = await readGalleryRoster(
      'antlion-lk-3d',
      Config.QUAD,
    );
    expect(antlion.filter(weaponModuleStyle)).toHaveLength(4);
    expect(antlion).toContainEqual(
      expect.objectContaining({
        location: L.FRONT_RIGHT_LEG,
        category: C.AMMUNITION,
      }),
    );
    const { loadout: arion } = await readGalleryRoster(
      'arion-unknown',
      Config.QUADVEE,
    );
    expect(arion.filter(weaponModuleStyle).map((m) => m.location)).toEqual([
      L.LEFT_TORSO,
      L.RIGHT_TORSO,
      L.CENTER_TORSO,
    ]);
    const { loadout: ares } = await readGalleryRoster(
      'ares-ars-v1-zeus',
      Config.TRIPOD,
    );
    expect(ares.filter(weaponModuleStyle)).toHaveLength(15);
    expect(
      ares.filter(
        (m) =>
          m.location === L.RIGHT_ARM &&
          weaponModuleStyle(m) === 'streak.srm.s1.r6',
      ),
    ).toHaveLength(3);
  }, 60_000);

  it('rejects missing and mismatched catalog references', async () => {
    await expect(
      readGalleryRoster('no-such-unit', Config.BIPED),
    ).rejects.toThrow(/no-such-unit/);
    await expect(
      readGalleryRoster('antlion-lk-3d', Config.BIPED),
    ).rejects.toThrow(/antlion-lk-3d/);
  });

  it('requires physical mounting evidence, including distinct instances and configuration-specific locations', async () => {
    const mock = jest.mocked(stockMounts);
    mock.mockResolvedValueOnce([{ ...laser, location: L.LEFT_ARM }]);
    await expect(
      readGalleryRoster('antlion-lk-3d', Config.QUAD),
    ).rejects.toThrow(/antlion-lk-3d.*one.*Left Arm/);
    mock.mockResolvedValueOnce([laser, laser]);
    await expect(
      readGalleryRoster('atlas-as7-d', Config.BIPED),
    ).rejects.toThrow(/atlas-as7-d.*duplicate.*one/);
    mock.mockResolvedValueOnce([{ ...laser, location: L.CENTER_LEG }]);
    await expect(
      readGalleryRoster('ares-ars-v1-zeus', Config.TRIPOD),
    ).resolves.toEqual({
      loadout: [{ ...laser, location: L.CENTER_LEG }],
      warnings: [],
      unresolved: [],
    });
  });

  it('retains the resolved subset without guessing a front mount or a location', async () => {
    jest
      .mocked(stockMounts)
      .mockResolvedValueOnce([
        { ...laser, instanceId: 'two', location: undefined },
        laser,
        { ...laser, instanceId: 'three', isRearMounted: undefined },
      ]);
    await expect(
      readGalleryRoster('atlas-as7-d', Config.BIPED),
    ).resolves.toEqual({
      loadout: [laser],
      warnings: ['unknown-location:two', 'unknown-facing:three'],
      unresolved: ['two', 'three'],
    });
  });

  it('reports the unplaced Uni Thumper and keeps the ammo the loader placed', async () => {
    const result = await readGalleryRoster(
      'uni-atae-70-artillerymech',
      Config.QUAD,
    );
    const ids = ['mount:Center Torso:thumper:0'];
    expect(result.unresolved).toEqual(ids);
    expect(result.warnings).toEqual(ids.map((id) => 'unknown-facing:' + id));
    expect(result.loadout).toEqual([
      expect.objectContaining({
        equipmentId: 'thumperammo',
        location: L.RIGHT_TORSO,
        slots: [7],
      }),
    ]);
  });

  it('distinguishes category guesses, unsupported weapons and visible fittings and counts jets per location', async () => {
    const row = (id: string, category: C): IMiniatureMount => ({
      instanceId: id,
      equipmentId: id,
      name: id,
      category,
      location: L.LEFT_TORSO,
      isRearMounted: false,
    });
    const jets = row('jump-jet-light', C.MOVEMENT);
    const items = [
      laser,
      row('unknown-gun', C.ENERGY_WEAPON),
      row('hatchet', C.PHYSICAL_WEAPON),
      row('mediumvibroblade', C.MISC_EQUIPMENT),
      row('tag', C.ELECTRONICS),
      jets,
      { ...jets, instanceId: 'right', location: L.RIGHT_TORSO },
      { ...jets, instanceId: 'left2' },
      row('partial-wing', C.MOVEMENT),
      row('ammo-lrm-5', C.AMMUNITION),
    ];
    jest.mocked(stockMounts).mockResolvedValueOnce(items);
    const result = await readGalleryRoster('atlas-as7-d', Config.BIPED);
    expect(result.loadout).toEqual(items);
    expect(result.warnings).toEqual([
      'category-style:unknown-gun',
      'missing-style:hatchet',
      'missing-style:mediumvibroblade',
      'fitting:tag',
      'designator:tag',
      'fitting:partial-wing',
      'jet:Left Torso x2',
      'jet:Right Torso x1',
    ]);
  });
});
