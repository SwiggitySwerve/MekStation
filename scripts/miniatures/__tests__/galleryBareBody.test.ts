/**
 * A body modelled without guns keeps every part of it.
 * @spec docs/miniature-weapon-mounts.md
 */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { exactGalleryPrint } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'cuts nothing out of a body whose source row says it is bare',
  async () => {
    const id = 'lightray-lgh-4y';
    const { job, recipes, directory } = exactGalleryPrint(id, id);
    const rosters = new Map<string, IGalleryRoster>();
    for (const v of job.body.variantIds)
      rosters.set(v, await readGalleryRoster(v, MechConfiguration.BIPED));
    const marked = recipes.map((row) => ({
      ...row,
      models: row.models.map((model) =>
        model.id === job.asset.id ? { ...model, bare: true as const } : model,
      ) as typeof row.models,
    }));
    const printed = selectGalleryPrint(job, recipes, rosters, directory);
    const bare = selectGalleryPrint(job, marked, rosters, directory);
    expect(printed.geometry).not.toHaveProperty('bare');
    expect(bare.geometry.bare).toBe(true);
    for (const level of LEVELS) {
      expect(printed[level].strip.removals).not.toEqual([]);
      const { original, strip, paired } = bare[level];
      expect([strip.removals, strip.warnings, paired]).toEqual([[], [], []]);
      expect(surfaceDigest(strip.surfaces)).toBe(surfaceDigest(original));
    }
  },
  60_000,
);
