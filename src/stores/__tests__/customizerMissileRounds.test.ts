/**
 * The customizer offers the special LRM and SRM rounds of a launcher's size to
 * the launchers that take them, a saved design keeps them, and the battle seeds
 * its bins with them.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  parseUnit,
  UnitLoaderService,
} from '@/services/units/unitLoaderService';
import { createUnitStore } from '@/stores/useUnitStore';
import { GameSide } from '@/types/gameplay';
import { Era } from '@/types/temporal/Era';
import { createAmmoWeaponMatcher } from '@/utils/equipment/ammunitionCompatibility';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

const ATLAS =
  'public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
/** What each ton of the Atlas's missiles is swapped for, and its bins then. */
const SWAPS = [
  ['semi-guided', 'ax', 7, 'anti-armor'],
  ['fragmentation', 'inferno', 15, 'inferno'],
  ['swarm', 'fragmentation', 15, 'fragmentation'],
  ['thunder', 'tandem-charge', 7, 'tandem-charge'],
] as const;

const load = (document: unknown, isCanonical: boolean) =>
  new UnitLoaderService().mapToUnitState(
    parseUnit(JSON.parse(JSON.stringify(document))),
    isCanonical,
  );

describe('missile rounds in the customizer', () => {
  it.each(SWAPS)(
    'lists %s LRMs and %s SRMs for the launchers and keeps them through a save',
    (lrmRound, srmRound, srmShots, srmMunition) => {
      const swaps = {
        'ammo-lrm-20': `ammo-lrm-20-${lrmRound}`,
        'ammo-srm-6': `ammo-srm-6-${srmRound}`,
      };
      const store = createUnitStore(
        load(
          JSON.parse(readFileSync(join(process.cwd(), ATLAS), 'utf8')),
          true,
        ),
      );
      const all = getEquipmentLookupService().getAllEquipment();
      const usable = createAmmoWeaponMatcher(
        store.getState().equipment.map((mount) => mount.equipmentId),
        all,
      );
      const offered = new Map(
        all.filter(usable).map((item) => [item.id, item] as const),
      );

      for (const [standard, special] of Object.entries(swaps)) {
        const mounts = store
          .getState()
          .equipment.filter((mount) => mount.equipmentId === standard);
        expect(mounts.length).toBeGreaterThan(0);
        for (const mount of mounts) {
          store.getState().removeEquipment(mount.instanceId);
          const added = store
            .getState()
            .addEquipmentAtLocation(offered.get(special)!, mount.location!);
          expect(added.success).toBe(true);
        }
      }

      const state = store.getState();
      const saved = serializeCustomUnitState(state, {
        id: 'custom-missile-rounds',
        chassis: state.chassis,
        variant: state.model,
        era: Era.LATE_SUCCESSION_WARS,
      });
      const ammo = load(saved, false)
        .equipment.map((mount) => mount.equipmentId)
        .filter((id) => id.startsWith('ammo-'));

      expect(ammo.filter((id) => id === swaps['ammo-lrm-20'])).toHaveLength(2);
      expect(ammo.filter((id) => id === swaps['ammo-srm-6'])).toHaveLength(1);

      const battle = adaptUnitFromData(saved as never, {
        side: GameSide.Player,
      });
      expect(
        Object.values(battle!.ammoState!)
          .filter((bin) => bin.munition !== undefined)
          .map((bin) => [bin.weaponType, bin.maxRounds, bin.munition]),
      ).toEqual([
        ['lrm-20', 6, lrmRound],
        ['lrm-20', 6, lrmRound],
        ['srm-6', srmShots, srmMunition],
      ]);
    },
  );
});
