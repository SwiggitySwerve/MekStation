/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { pairedArmLiners } from '../gallery/armLiners';
import { measureLevel } from '../gallery/measure';
import { seatContact } from '../gallery/seats';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { countOpenSeams } from '../gallery/verifySeams';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'lament-lmt-2r';
const lament = galleryPrintFixture(id);

async function loadLament() {
  const { job } = exactGalleryPrint(id);
  const choice = await lament();
  expect(choice.score).toMatchObject({
    modelId: 'lament-lmt-2d',
    identified: true,
    paired: 4,
    requested: 4,
  });
  const stock = choice.stock.find((s) => s.id === choice.stockId)!;
  const raw = (level: MountLevel, armsOnly = false) =>
    stripGalleryWeapons(
      choice[level].original,
      choice.geometry,
      armsOnly
        ? stock.roster.loadout.filter(
            (m) => m.location === L.LEFT_ARM || m.location === L.RIGHT_ARM,
          )
        : stock.roster.loadout,
    );
  return {
    job,
    choice,
    status: stock.status,
    raw,
    loadout: stock.roster.loadout,
  };
}

itWithModels(
  'clears both Lament PPC liners and their fasteners without sacrificing the closed arm receivers',
  async () => {
    const { job, choice, raw } = await loadLament();
    const { stock, stockId, asset, geometry } = choice;
    expect(stock).toHaveLength(6);
    let reference;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const before = raw(level, true);
      const { strip, paired } = choice[level];
      const original = stripMesh(before.surfaces, G.Upper);
      const bare = stripMesh(strip.surfaces, G.Upper);
      const expected = new StripEdits(original);
      expect(paired).toHaveLength(4);
      for (const sign of [-1, 1]) {
        // This print has one inner tube with three pairs of bolt heads.
        // Keep the rear plug, the smaller adjacent bore and the outer armor.
        const pieces = original.shells.filter(
          (s) =>
            sign * s.lo[0] > 12 &&
            sign * s.lo[0] < 17 &&
            s.lo[1] > 11 &&
            s.hi[1] > 13.3 &&
            s.lo[2] > 31 &&
            s.hi[2] < 35,
        );
        expect(pieces).toHaveLength(7);
        const triangles = pieces.flatMap((s) => s.triangles);
        expect(expected.remove(triangles)).toBe(true);
        const x = sign * 14.66,
          z = 33.12;
        expect(frontFace(original, undefined, x, z, 1).depth).toBeGreaterThan(
          20,
        );
        const root = before.removals.find(
          (r) => r.kind === 'trim' && Math.sign(r.center[0]) === sign,
        )!;
        for (const [dx, dz] of [
          [0, 0],
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ])
          expect(
            frontFace(bare, undefined, x + dx, z + dz, 1).depth,
          ).toBeCloseTo(root.center[1], 4);
        expect(
          strip.removals.find((r) => r.location === root.location),
        ).toEqual({
          ...root,
          removedTriangles: root.removedTriangles + triangles.length,
        });
      }
      // Two mirrored laser housings with independent insets. The lower
      // armor control box is not a laser even on the simplified print.
      const sockets = original.shells.filter(
        (s) => s.lo[2] > 39 && s.hi[2] < 43 && s.hi[1] > 7,
      );
      expect(sockets).toHaveLength(4);
      expect(expected.remove(sockets.flatMap((s) => s.triangles))).toBe(true);
      const box = original.shells.filter(
        (s) =>
          s.lo[0] < 0 &&
          s.lo[0] > -9 &&
          s.lo[2] > 30 &&
          s.hi[2] < 36 &&
          s.hi[1] > 9,
      );
      expect(box).toHaveLength(1);
      const control = shellWitness(box[0]);
      expect(witnessedShell(bare, control)).toBeDefined();
      expect(surfaceDigest(strip.surfaces)).toBe(
        surfaceDigest(expected.apply(before.surfaces)),
      );
      expect(strip.warnings).toEqual(before.warnings);
      const { record, stockIssues } = await measureLevel(
        {
          body: job.body,
          asset,
          geometry,
          stockId,
          loadouts: stock.map((v) => v.roster.loadout),
          views: false,
        },
        level,
        choice[level],
        reference,
      );
      for (const sign of [-1, 1]) {
        const seat = record.table.hardpoints.find(
          (s) => s.id === (sign < 0 ? 'lt-front' : 'rt-front'),
        )!;
        const [x, y, z] = seatContact(seat);
        expect(x).toBeCloseTo(sign * 6.46, 2);
        expect(z).toBeCloseTo(41.1, 1);
        expect(y).toBeCloseTo(4.23, 2);
        const root = paired.find((r) => r.location === seat.location)!;
        const [u, v, w] = root.center;
        expect(frontFace(bare, undefined, u, w, 1).depth).toBeCloseTo(v, 5);
        // Reusing the measured studio axis on the simplified sloping
        // armor may shift the surface depth by less than 1% of the rim.
        expect(
          Math.abs(frontFace(bare, undefined, x, z, 1).depth - y),
        ).toBeLessThan(0.01 * seat.barrelFit!.width * seat.anchor.rest.scale);
        expect(seat.barrelFit?.estimated).toBeFalsy();
        expect(seat.barrelFit!.width * seat.anchor.rest.scale).toBeCloseTo(
          1.48,
          2,
        );
        expect(
          seat.anchor.rest.origin[1] +
            seat.barrelFit!.front * seat.anchor.rest.scale,
        ).toBeCloseTo(8.49, 2);
      }
      for (const section of [
        S.LEFT_TORSO,
        S.RIGHT_TORSO,
        S.LEFT_FOREARM,
        S.RIGHT_FOREARM,
      ]) {
        const lost = sectionSubtree(section, geometry.configuration);
        const cuts = record.table.sectionCuts!.filter((c) =>
          lost.includes(c.section),
        );
        const damaged = segmentBodySurfaces(strip.surfaces, lost, cuts);
        expect(damaged.removedTriangles).toBeGreaterThan(0);
        expect(countOpenSeams(strip.surfaces, damaged.surfaces, cuts)).toBe(0);
        const rest = stripMesh(damaged.surfaces, G.Upper);
        expect(!!witnessedShell(rest, control)).toBe(section !== S.LEFT_TORSO);
        if (section === S.LEFT_TORSO) {
          // A sliced piece also loses its witness. Probe the actual relief
          // on the surviving side of the old cut to catch a clipped remnant.
          expect(frontFace(bare, undefined, -5.3, 34, 1).depth).toBeGreaterThan(
            8.7,
          );
          expect(frontFace(rest, undefined, -5.3, 34, 1).depth).toBeLessThan(
            8.2,
          );
        }
      }
      expect(stockIssues).toEqual(stock.map(() => []));
      expect(record.sectionIssues).toEqual([]);
      expect(record.registrationIssues).toEqual([]);
      expect(record.probeIssues).toEqual([]);
      expect(record.customIssues).toEqual([]);
      reference = record.table.hardpoints;
    }
  },
  90000,
);

itWithModels(
  'refuses to erase non-weapon details or unconfirmed PPC liner axes',
  async () => {
    const { choice, status, raw, loadout } = await loadLament();
    const high = raw(MountLevel.Studio);
    const low = raw(MountLevel.Board);
    const original = surfaceDigest(high.surfaces);
    const detail = low.surfaces.map((s) =>
      s.group === G.Upper && s.material === M.Weapon
        ? { ...s, material: M.Trim }
        : s,
    );
    expect(
      pairedArmLiners(
        high,
        { ...low, surfaces: detail },
        choice.geometry,
        status,
        choice.board.original,
        loadout,
      ),
    ).toBeUndefined();
    const flipped = low.removals.map((r) =>
      r.location === L.RIGHT_ARM ? { ...r, rear: true } : r,
    );
    expect(
      pairedArmLiners(
        high,
        { ...low, removals: flipped },
        choice.geometry,
        status,
        choice.board.original,
        loadout,
      ),
    ).toBeUndefined();
    expect(surfaceDigest(high.surfaces)).toBe(original);
  },
  90000,
);
