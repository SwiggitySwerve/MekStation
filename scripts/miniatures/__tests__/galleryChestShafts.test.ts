/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { pairedChestShafts } from '../gallery/chestShafts';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { stripGalleryWeapons } from '../gallery/strip';
import { StripEdits, stripMesh } from '../gallery/stripMesh';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'solitaire-unknown';
const print = galleryPrintFixture(id);
itWithModels(
  'refits both Solitaire chest lasers to the printed upper and lower openings on both meshes',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const { record, row } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('solitaire-2');
    expect(record.checks.paired).toBe(3);
    expect(record.checks.registration).toBe(true);
    expect(record.checks.sections).toBe(true);
    expect(record.checks.custom).toBe(true);
    expect(record.checks.geometry).toBe(true);
    expect(record.checks.removals).toBe(true);
    expect(row.clear).toBe(row.variants);
    expect(record.approved).toBe(false);
    for (const level of [record.levels.studio, record.levels.board]) {
      const roots = level.removals.filter((r) => r.location === L.LEFT_TORSO);
      expect(roots).toHaveLength(2);
      expect(roots.every((r) => r.removedTriangles > 0 && !r.stockPiece)).toBe(
        true,
      );
      expect(level.warnings).toEqual([]);
      const seats = level.table.hardpoints.filter(
        (s) => s.location === L.LEFT_TORSO && s.facing === 'front',
      );
      expect(seats).toHaveLength(2);
      for (const [style, center] of [
        ['laser.heavy.s1', [-3.699, 3.08, 37.745]],
        ['laser.heavy.s2', [-4.008, 7.62, 30.284]],
      ] as const) {
        const weapon = level.stockPlacements.find((w) => w.style === style)!;
        const seat = seats.find((s) => s.id === weapon.hardpointId)!;
        expect(seat.barrelFit?.estimated).toBeUndefined();
        const position = applyFrame(seat.anchor.rest, [
          0,
          seat.barrelFit!.front,
          0,
        ]);
        for (const [i, v] of center.entries())
          expect(position[i]).toBeCloseTo(v, 2);
      }
    }
  },
  120000,
);

itWithModels(
  'limits the paint exception to the two independent Solitaire shafts and refuses glass on either mesh',
  async () => {
    const p = await print();
    const { roster, status } = p.stock.find((s) => s.id === p.stockId)!;
    const [high, low] = [p.studio, p.board].map((level) =>
      stripGalleryWeapons(level.original, p.geometry, roster.loadout),
    );
    const pair = pairedChestShafts(high, low, p.geometry, status)!;
    expect(pair?.high.removals).toHaveLength(3);
    expect(pair.high.warnings).toEqual([]);
    expect(pair.low.warnings).toEqual([]);
    for (const [i, source] of [high, low].entries()) {
      const mesh = stripMesh(source.surfaces, G.Upper);
      // These bounds identify the isolated artist shells independently of the
      // recognizer, so this comparison also pins the full head and both sleeves.
      const shafts = mesh.shells.filter(
        (s) =>
          s.lo[0] < -4.7 &&
          s.hi[0] < -2.6 &&
          s.lo[2] > 28.8 &&
          s.hi[2] < 39.2 &&
          Math.abs(s.hi[1] - s.lo[1] - 6.415) < 0.01,
      );
      expect(shafts).toHaveLength(2);
      const faces = shafts.flatMap((s) => s.triangles);
      expect(new StripEdits(mesh).remove(faces)).toBe(false);
      const stripe = new Set(faces.filter((t) => mesh.protectedFaces.has(t)));
      expect(stripe.size).toBe(i === 0 ? 11 : 10);
      for (const t of stripe) {
        expect(mesh.materialByTriangle[t]).toBe(M.Helmet);
        for (const v of mesh.indices.subarray(t * 3, t * 3 + 3)) {
          const x = mesh.positions[v * 3],
            z = mesh.positions[v * 3 + 2];
          expect(x >= -2.791 && x <= -2.769 && z >= 37.664 && z <= 37.754).toBe(
            true,
          );
        }
      }
      const expected = new StripEdits({
        ...mesh,
        protectedFaces: new Set(
          [...mesh.protectedFaces].filter((t) => !stripe.has(t)),
        ),
      });
      expect(expected.remove(faces)).toBe(true);
      const retained = i === 0 ? pair.high : pair.low;
      expect(surfaceDigest(retained.surfaces)).toBe(
        surfaceDigest(expected.apply(source.surfaces)),
      );
      const glass = (s: typeof source) =>
        surfaceDigest(
          s.surfaces.filter(
            (part) => part.material === M.Eye || part.material === M.Glint,
          ),
        );
      expect(glass(retained)).toBe(glass(source));
      // A single reversed triangle breaks the intact lower reference while
      // keeping the shaft extents, sections, bores and socket contacts.
      const lower = shafts.find((s) => s.hi[2] < 33)!;
      let offset = 0;
      const flipped = source.surfaces.map((s) => {
        if (s.group !== G.Upper) return s;
        const j = lower.triangles[0] * 3 - offset;
        offset += s.indices.length;
        if (j < 0 || j >= s.indices.length) return s;
        const indices = s.indices.slice();
        [indices[j], indices[j + 1]] = [indices[j + 1], indices[j]];
        return { ...s, indices };
      });
      const damaged = { ...source, surfaces: flipped };
      const uncertain = pairedChestShafts(
        i === 0 ? damaged : high,
        i === 1 ? damaged : low,
        p.geometry,
        status,
      );
      for (const level of [uncertain?.high, uncertain?.low])
        expect(level?.warnings).toEqual([
          'source-helmet-paint:Left Torso:shaft',
        ]);
      let first = 0;
      const surfaces = source.surfaces.flatMap((s) => {
        if (s.group !== G.Upper) return [s];
        const start = first;
        first += s.indices.length / 3;
        if (s.material !== M.Helmet) return [s];
        const marked = (_: number, k: number) =>
          stripe.has(start + Math.floor(k / 3));
        return [
          { ...s, indices: s.indices.filter((v, k) => !marked(v, k)) },
          { ...s, material: M.Glint, indices: s.indices.filter(marked) },
        ];
      });
      const changed = { ...source, surfaces };
      expect(
        pairedChestShafts(
          i === 0 ? changed : high,
          i === 1 ? changed : low,
          p.geometry,
          status,
        )?.high.removals.length,
      ).toBeUndefined();
    }
    const rear = {
      ...status,
      weapons: status.weapons.map((w) =>
        w.location === L.LEFT_TORSO ? { ...w, isRearMounted: true } : w,
      ),
    };
    expect(
      pairedChestShafts(high, low, p.geometry, rear)?.high.removals.length,
    ).toBeUndefined();
  },
  120000,
);
