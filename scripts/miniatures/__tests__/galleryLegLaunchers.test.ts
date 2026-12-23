/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { omittedSectionsForLocations } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { pairedLegLaunchers } from '../gallery/legLaunchers';
import { measureLevel } from '../gallery/measure';
import { collarMatches } from '../gallery/registration';
import { stripGalleryWeapons } from '../gallery/strip';
import { galleryPrintFixture } from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 80;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const cases = [
  {
    id: 'hatamoto-kaeru-htm-35x',
    model: 'hatamoto-kaeru-htm-35k',
    locations: [L.LEFT_LEG, L.RIGHT_LEG],
    openings: 4,
  },
  {
    id: 'super-wasp-wsp-2a-x',
    model: 'super-wasp-standard',
    locations: [L.LEFT_LEG],
    openings: 2,
  },
].map((c) => ({ ...c, load: galleryPrintFixture(c.id) }));

itWithModels(
  'rejects a shifted board-only row and ambiguous leg equipment',
  async () => {
    const choice = await cases[1].load();
    const { geometry, stock, stockId } = choice;
    const {
      roster: { loadout },
      status,
    } = stock.find((v) => v.id === stockId)!;
    const raw = (level: MountLevel) =>
      stripGalleryWeapons(choice[level].original, geometry, loadout);
    const high = raw(MountLevel.Studio),
      low = raw(MountLevel.Board);
    expect(!!pairedLegLaunchers(high, low, geometry, status)).toBe(true);
    // Preserve the board rack, its support, and every opening by translating
    // the entire lower group. Only cross-detail registration should reject it.
    const shifted = {
      ...low,
      surfaces: low.surfaces.map((s) =>
        s.group === G.Lower
          ? {
              ...s,
              positions: s.positions.map((v, i) => (i % 3 === 0 ? v + 0.4 : v)),
            }
          : s,
      ),
    };
    expect(!!pairedLegLaunchers(high, shifted, geometry, status)).toBe(false);
    const leg = status.weapons.find((w) => w.location === L.LEFT_LEG)!;
    expect(
      !!pairedLegLaunchers(high, low, geometry, {
        ...status,
        weapons: [...status.weapons, leg],
        requested: status.requested + 1,
      }),
    ).toBe(false);
    expect(
      !!pairedLegLaunchers(high, low, geometry, {
        ...status,
        weapons: status.weapons.map((w) =>
          w === leg ? { ...w, isRearMounted: true } : w,
        ),
      }),
    ).toBe(false);
  },
  60000,
);

for (const { id, model, locations, openings, load } of cases) {
  itWithModels(
    `reuses each printed leg rack on ${id} at both detail levels`,
    async () => {
      const choice = await load();
      const { stock, stockId, geometry, asset } = choice;
      expect(asset.id).toBe(model);
      const { body } = readGalleryJobs([id]).jobs[0];
      const input = {
        body,
        asset,
        stockId,
        geometry,
        loadouts: stock.map((v) => v.roster.loadout),
        views: false,
      };
      const { loadout } = stock.find((v) => v.id === stockId)!.roster;
      const leg = (m: (typeof loadout)[number]) =>
        !!m.location &&
        locations.includes(m.location) &&
        !!weaponModuleStyle(m);
      const empty = loadout.filter((m) => !leg(m));
      const custom = loadout.map((m) =>
        leg(m)
          ? { ...m, equipmentId: 'medium-laser', name: 'Medium Laser' }
          : m,
      );
      let reference;
      for (const level of [MountLevel.Studio, MountLevel.Board]) {
        const { paired, strip } = choice[level];
        const { record } = await measureLevel(
          input,
          level,
          choice[level],
          reference,
        );
        const { table } = record;
        reference = table.hardpoints;
        expect(record.sectionIssues).toEqual([]);
        const matches = collarMatches(
          paired,
          table.hardpoints,
          record.stockPlacements,
        );
        const seats = locations.map((location) => {
          const roots = paired.filter((r) => r.location === location);
          expect(roots).toHaveLength(1);
          const [root] = roots;
          expect(root.face?.wells).toHaveLength(openings);
          expect(root.capTriangles).toBeGreaterThan(0);
          const original = strip.removals.find((r) => r.location === location)!;
          const studio = choice.studio.strip.removals.find(
            (r) => r.location === location,
          )!;
          if (level === MountLevel.Board) {
            expect(original.face).not.toBe(studio.face);
            expect(root.face).toBe(studio.face);
          }
          expect(strip.warnings.join(',')).not.toContain(location);
          const seat = table.hardpoints.find((h) => matches.get(h) === root)!;
          expect(seat.group).toBe(G.Lower);
          const wells = seat.podFace!.profile!.wells!;
          expect(wells).toHaveLength(openings);
          expect(seat.anchor.rest.forward).toEqual(studio.face!.frame.forward);
          // collarMatches checked the world-space positions. The fitted
          // local up axis must also follow the roll of this one-column rack.
          const xs = wells.map((w) => w.x);
          expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(
            Math.min(...wells.map((w) => w.radius)) / 10,
          );
          if (location === L.RIGHT_LEG)
            expect(seat.anchor.rest.forward[2]).toBeCloseTo(0.5, 2);
          return seat;
        });
        const base = {
          tonnage: TONNAGE,
          assetId: asset.id,
          bodySurfaces: strip.surfaces,
          level,
          table,
        };
        for (const gear of [loadout, empty, custom]) {
          const intact = assembleCustomMount({ ...base, loadout: gear });
          for (const loss of locations) {
            const omittedSections = omittedSectionsForLocations(
              [loss],
              C.BIPED,
            );
            const damaged = assembleCustomMount({
              ...base,
              loadout: gear,
              omittedSections,
            });
            expect(damaged.placements).toEqual(
              intact.placements.filter(
                (p) => !omittedSections.includes(p.section),
              ),
            );
            for (const seat of seats) {
              const alive = seat.location !== loss;
              const mounted = (result: typeof intact) =>
                result.placements.filter((p) => p.hardpointId === seat.id);
              expect(mounted(intact)).toHaveLength(gear === empty ? 0 : 1);
              expect(mounted(damaged)).toHaveLength(
                alive && gear !== empty ? 1 : 0,
              );
              expect(intact.emptyCovers.includes(seat.id)).toBe(gear === empty);
              expect(damaged.emptyCovers.includes(seat.id)).toBe(
                alive && gear === empty,
              );
            }
          }
        }
      }
    },
    120000,
  );
}
