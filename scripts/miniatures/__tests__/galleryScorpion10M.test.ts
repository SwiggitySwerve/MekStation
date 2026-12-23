/**
 * The Scorpion SCP-10M has its own artist print (Spn10Mpose.stl): the
 * SCP-1N hull with a ten-opening roof launcher rack and a roof PPC.
 * MegaMek mm-data 50f7efef,
 * data/mekfiles/meks/3085u/Phoenix/Scorpion SCP-10M.mtf:60-62 mounts the
 * LRM 10 in the Left Torso and the Heavy PPC in the Right Torso. The rack
 * stands over the hull centerline, so the fit must give it to the left torso
 * explicitly, keep the artist pieces as stock and drop each with its side.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { hardpointTableErrors } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ICatapultCandidate } from '../gallery/catapultCarrier';

import { detailComparison } from '../gallery/registration';
import { tableSized } from '../gallery/tableSized';
import { createGalleryVerifier } from '../gallery/verify';
import { crosses, meshTree } from '../mounts/checks';
import { exactStockFit } from '../reviewStock';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 55;
const SIZING = { tonnage: TONNAGE };

jest.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {},
}));
jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.setTimeout(300_000);

/** Every artist piece that was scaled to the table, in its printed size. */
const mockPrinted: Parameters<typeof tableSized>[] = [];
jest.mock('../gallery/tableSized', () => {
  const real = jest.requireActual('../gallery/tableSized');
  return {
    tableSized: (...args: Parameters<typeof tableSized>) => {
      mockPrinted.push(args);
      return real.tableSized(...args);
    },
  };
});

const ID = 'scorpion-scp-10m';
const LRM = 'mount:Left Torso:lrm-10:0';
const PPC = 'mount:Right Torso:heavy-ppc:0';

type Mesh = readonly IMiniatureSurface[];
const triangles = (s: Mesh) => s.reduce((n, x) => n + x.indices.length / 3, 0);

function bounds(mesh: Mesh) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of mesh)
    for (let i = 0; i < positions.length; i += 3)
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], positions[i + k]);
        hi[k] = Math.max(hi[k], positions[i + k]);
      }
  return { lo, hi };
}

describeWithModels('Scorpion SCP-10M own print', () => {
  let fit: ICatapultCandidate;

  beforeAll(async () => {
    fit = (await exactStockFit(ID)).fit;
  });

  it('fits the exact SCP-10M print with matching seats at both levels', () => {
    expect(fit).toMatchObject({ stockId: ID, modelId: ID, approved: false });
    const rows = detailComparison(
      fit.levels.studio.table.hardpoints,
      fit.levels.board.table.hardpoints,
    );
    expect(rows.map((r) => r.id).sort()).toEqual(['lt-roof', 'rt-barrel']);
    expect(rows.filter((r) => r.issue)).toEqual([]);
  });

  it.each(LEVELS)(
    '%s: the LRM 10 is the left torso roof rack and the Heavy PPC the right roof barrel',
    (level) => {
      const { table, stock, empty, body, pieces, stockIssues, sectionIssues } =
        fit.levels[level];
      expect(hardpointTableErrors(table)).toEqual([]);
      expect(stockIssues).toEqual([]);
      expect(sectionIssues).toEqual([]);
      expect(
        stock.placements.map((p) => [p.instanceId, p.hardpointId, p.section]),
      ).toEqual([
        [LRM, 'lt-roof', S.LEFT_TORSO],
        [PPC, 'rt-barrel', S.RIGHT_TORSO],
      ]);
      const seat = (id: string) => table.hardpoints.find((h) => h.id === id)!;
      expect(seat('lt-roof')).toMatchObject({
        location: L.LEFT_TORSO,
        section: S.LEFT_TORSO,
      });
      expect(seat('rt-barrel')).toMatchObject({
        location: L.RIGHT_TORSO,
        section: S.RIGHT_TORSO,
      });
      // The artist rack sits over the hull centerline, above the roof, and
      // fires forward and slightly up. The barrel lies on the right roof.
      const rack = pieces.find((p) => p.key === LRM)!;
      const barrel = pieces.find((p) => p.key === PPC)!;
      const r = bounds(rack.surfaces),
        b = bounds(barrel.surfaces);
      expect(Math.abs((r.lo[0] + r.hi[0]) / 2)).toBeLessThan(1);
      // Along the seat's axes the rack has its launcher's length, and one
      // factor across gives it the table's width times height.
      const inSeat = (mesh: Mesh) => {
        const { lo, hi } = bounds(
          transformByFrame(
            mesh,
            invertFrame({ ...seat('lt-roof').anchor.rest, scale: 1 }),
          ),
        );
        return [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
      };
      const own = inSeat(rack.surfaces);
      const [wide, , high] = inSeat(
        mockPrinted.find(
          (call) => call[1] === seat('lt-roof') && call[3] === level,
        )![0].surfaces,
      );
      const size = gunExtents('missile.lrm.s2.r10', level, SIZING);
      const across = Math.sqrt((size.width / wide) * (size.height / high));
      expect(own[0]).toBeCloseTo(wide * across, 4);
      expect(own[1]).toBeCloseTo(size.length, 4);
      expect(own[2]).toBeCloseTo(high * across, 4);
      expect(own[0] * own[2]).toBeCloseTo(size.width * size.height, 3);
      expect(seat('lt-roof').anchor.rest.forward[1]).toBeGreaterThan(0.98);
      expect(seat('lt-roof').anchor.rest.forward[2]).toBeGreaterThan(0.05);
      expect(b.lo[0]).toBeGreaterThan(2.5);
      expect(b.hi[1] - b.lo[1]).toBeGreaterThan(10);
      // Stock is exactly the bare body plus the two artist pieces.
      expect(surfaceDigest(stock.surfaces)).toBe(
        surfaceDigest(merge([...body, ...rack.surfaces, ...barrel.surfaces])),
      );
      expect(empty.placements).toEqual([]);
      expect(surfaceDigest(empty.surfaces)).toBe(surfaceDigest(body));
      // Nothing of the printed rack stays on the bare deck inside its
      // footprint.
      const print = bounds(
        mockPrinted.find(
          (call) => call[1] === seat('lt-roof') && call[3] === level,
        )![0].surfaces,
      );
      // It stands where the print stood; its base may sink, never lift.
      expect(r.lo[2]).toBeLessThanOrEqual(print.lo[2] + 1e-4);
      const above = body.some(({ positions }) => {
        for (let i = 0; i < positions.length; i += 3)
          if (
            positions[i] > print.lo[0] + 0.2 &&
            positions[i] < print.hi[0] - 0.2 &&
            positions[i + 1] > print.lo[1] + 0.2 &&
            positions[i + 1] < print.hi[1] - 0.2 &&
            positions[i + 2] > print.lo[2] + 0.01
          )
            return true;
        return false;
      });
      expect(above).toBe(false);
    },
  );

  it.each(LEVELS)(
    '%s: each declared loss takes exactly its own weapons and leaves the rest on the cut body',
    (level) => {
      const { table, body, pieces, stock, assemble } = fit.levels[level];
      const cuts = table.sectionCuts ?? [];
      const declared = [...new Set(cuts.map((c) => c.section))];
      for (const s of [S.LEFT_TORSO, S.RIGHT_TORSO, S.HEAD])
        expect(declared).toContain(s);
      const intact = meshTree(body);
      const tree = new Map(pieces.map((p) => [p.key, meshTree(p.surfaces)]));
      for (const p of pieces)
        expect(crosses(intact, tree.get(p.key)!)).toBe(true);
      const floating: string[] = [];
      for (const section of declared) {
        const lost = sectionSubtree(section, table.configuration);
        const damaged = assemble(lost);
        const where = level + ' ' + section;
        const keep = stock.placements.filter((p) => !lost.includes(p.section));
        expect([where, damaged.placements]).toEqual([where, keep]);
        const cut = segmentBodySurfaces(body, lost, cuts).surfaces;
        const kept = pieces.filter((p) =>
          keep.some((k) => k.instanceId === p.key),
        );
        expect([where, triangles(damaged.surfaces)]).toEqual([
          where,
          triangles(cut) + kept.reduce((n, p) => n + triangles(p.surfaces), 0),
        ]);
        const carrier = meshTree(cut);
        for (const p of kept)
          if (!crosses(carrier, tree.get(p.key)!))
            floating.push(where + ' ' + p.key);
      }
      expect(floating).toEqual([]);
      const ids = (loss: S) =>
        assemble(sectionSubtree(loss, table.configuration)).placements.map(
          (p) => p.instanceId,
        );
      expect(ids(S.LEFT_TORSO)).toEqual([PPC]);
      expect(ids(S.RIGHT_TORSO)).toEqual([LRM]);
    },
  );

  it.each(LEVELS)(
    '%s: a replacement left torso launcher mounts on the roof rack seat',
    (level) => {
      const { table, body, hardware, pieces } = fit.levels[level];
      const loadout = [
        {
          location: L.LEFT_TORSO,
          isRearMounted: false,
          name: 'LRM 15',
          equipmentId: 'LRM 15',
          instanceId: 'custom-lt',
        },
        {
          location: L.RIGHT_TORSO,
          isRearMounted: false,
          name: 'Large Laser',
          equipmentId: 'Large Laser',
          instanceId: 'custom-rt',
        },
      ];
      expect(
        createGalleryVerifier(
          body,
          table,
          level,
          TONNAGE,
          hardware,
        ).checkLoadout(loadout),
      ).toEqual([]);
      const input = {
        tonnage: TONNAGE,
        assetId: ID,
        level,
        bodySurfaces: body,
        table,
        loadout,
      };
      const swap = assembleCustomMount(input, hardware);
      expect(
        swap.placements.map((p) => [p.instanceId, p.hardpointId, p.style]),
      ).toEqual([
        ['custom-lt', 'lt-roof', 'missile.lrm.s2.r15'],
        ['custom-rt', 'rt-barrel', 'laser.s3'],
      ]);
      // Generated hardware, not the artist rack, and it rests on the hull.
      const generated = hardware(
        table.hardpoints.find((h) => h.id === 'lt-roof')!,
        ['missile.lrm.s2.r15'],
        level,
        SIZING,
      );
      const mesh = [...generated.supports, ...generated.weapons.flat()];
      expect(surfaceDigest(mesh)).not.toBe(
        surfaceDigest(pieces.find((p) => p.key === LRM)!.surfaces),
      );
      expect(crosses(meshTree(body), meshTree(mesh))).toBe(true);
      const lost = assembleCustomMount(
        {
          ...input,
          omittedSections: sectionSubtree(S.LEFT_TORSO, table.configuration),
        },
        hardware,
      );
      expect(lost.placements.map((p) => p.instanceId)).toEqual(['custom-rt']);
    },
  );
});
