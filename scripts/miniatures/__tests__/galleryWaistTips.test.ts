/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { StripEdits, stripMesh } from '../gallery/stripMesh';
import { stripWaistTips } from '../gallery/stripWaistTips';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const read = galleryPrintFixture('juggernaut-jg-r9t1');

itWithModels(
  'takes both rows of Juggernaut feed tips with the torso guns and keeps the central plate',
  async () => {
    const print = await read();
    for (const level of ['studio', 'board'] as const) {
      const { original, strip } = print[level];
      const mesh = stripMesh(original, G.Lower);
      const waist = groupBounds(original, G.Lower).hi[2];
      const tips = mesh.shells.filter(
        (s) =>
          s.hi[2] === waist &&
          s.lo[2] > waist - 0.3 &&
          s.lo[1] > 2.5 &&
          s.hi[1] < 3.5,
      );
      expect(tips).toHaveLength(6);
      const removed = strip.removals.filter((r) => r.waistTriangles);
      expect(removed).toHaveLength(6);
      for (const tip of tips) {
        const x = (tip.lo[0] + tip.hi[0]) / 2;
        const matches = removed.filter(
          (r) =>
            r.location === (x > 0 ? L.RIGHT_TORSO : L.LEFT_TORSO) &&
            Math.abs(r.center[0] - x) < 0.25,
        );
        expect(matches).toHaveLength(1);
        expect(matches[0].waistTriangles).toBe(tip.triangles.length);
      }
      const expected = new StripEdits(mesh);
      expect(expected.remove(tips.flatMap((s) => s.triangles))).toBe(true);
      const remaining = strip.surfaces.filter((s) => s.group === G.Lower);
      expect(surfaceDigest(remaining)).toBe(
        surfaceDigest(
          expected.apply(original).filter((s) => s.group === G.Lower),
        ),
      );
      expect(
        stripMesh(remaining, G.Lower).shells.some(
          (s) =>
            s.lo[0] < 0 &&
            s.hi[0] > 0 &&
            s.hi[2] === waist &&
            s.lo[2] > waist - 0.3,
        ),
      ).toBe(true);
      expect(strip.warnings).toEqual(
        expect.arrayContaining([
          'strip-unresolved:Left Torso:front:8/10',
          'strip-unresolved:Right Torso:front:8/10',
        ]),
      );
    }
  },
  90000,
);

itWithModels(
  'requires the removed casing and its opposite seam winding before dropping any tips',
  async () => {
    const {
      studio: { strip, original },
    } = await read();
    const waist = groupBounds(original, G.Lower).hi[2];
    const body = [
      ...original.filter((s) => s.group === G.Lower),
      ...strip.surfaces.filter((s) => s.group === G.Upper),
    ];
    const removals = strip.removals.map(({ waistTriangles = 0, ...r }) => ({
      ...r,
      removedTriangles: r.removedTriangles - waistTriangles,
    }));
    const upper = stripMesh(original, G.Upper);
    const kept = stripMesh(strip.surfaces, G.Upper);
    const dropped = upper.shells.filter(
      (s) =>
        !kept.shells.some(
          (t) =>
            s.triangles.length === t.triangles.length &&
            s.lo.every((v, i) => v === t.lo[i] && s.hi[i] === t.hi[i]),
        ),
    );
    const edits = new StripEdits(upper);
    expect(edits.remove(dropped.flatMap((s) => s.triangles))).toBe(true);
    const casings = edits.removed(original);
    expect(
      stripWaistTips(body, () => casings, removals, waist)?.removals,
    ).toEqual(strip.removals);
    const backwards = casings.map((s) => ({
      ...s,
      indices: s.indices.slice().reverse(),
    }));
    expect(
      stripWaistTips(body, () => backwards, removals, waist),
    ).toBeUndefined();
    const stale = removals.map((r) => ({
      ...r,
      removedTriangles: r.removedTriangles + 1,
    }));
    expect(stripWaistTips(body, () => casings, stale, waist)).toBeUndefined();
  },
  90000,
);
