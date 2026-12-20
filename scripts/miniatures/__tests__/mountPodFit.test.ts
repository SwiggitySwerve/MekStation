/**
 * Cross-check custom swaps against the actual seat recipes used by the
 * offline builder. The isolated hardware makes depth errors visible even
 * when a front view would hide them.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { HardpointAnchorKind } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { placeSeatPiecesAtRest } from '../mounts/assemble';
import { readBodyRecipes } from '../mounts/bodies';
import { LEVELS } from '../mounts/geometry';

const recipes = readBodyRecipes();
const catapult = recipes.find((r) => r.body.id === 'catapult-cplt-c1')!;
const pod = PREPARED_HARDPOINTS.table(catapult.body.id)!;
const panther = PREPARED_HARDPOINTS.table('panther-alley-cat-1')!;

function weapon(location: L, name: string, index = 0) {
  return { location, name, equipmentId: name, instanceId: location + index };
}

describe.each(LEVELS)('prepared pod fit at %s detail', (level) => {
  const input = { assetId: 'custom', level, bodySurfaces: [], table: pod };

  it.each([
    ['paired lasers', ['laser.s2', 'laser.s2']],
    ['short SRM rack', ['missile.srm.s1.r2']],
  ] as const)('keeps %s beyond the Catapult torso collars', (_, styles) => {
    const seats = pod.hardpoints.filter(
      (s) => s.id.endsWith('-laser') && !s.id.includes('lower'),
    );
    expect(seats).toHaveLength(4);
    for (const seat of seats) {
      if (seat.anchor.kind !== HardpointAnchorKind.SEAT) throw Error(seat.id);
      const local = invertFrame(seat.anchor.rest);
      const { weapons } = seatHardware(
        { ...seat, anchor: seat.anchor },
        styles,
        level,
      );
      expect(weapons).toHaveLength(styles.length);
      for (const gun of weapons) {
        let muzzle = -Infinity;
        for (const { positions: p } of gun) {
          for (let i = 0; i < p.length; i += 3) {
            muzzle = Math.max(
              muzzle,
              applyFrame(local, [p[i], p[i + 1], p[i + 2]])[1],
            );
          }
        }
        // The retained artist collars extend 5.06 local units from the plug.
        expect(muzzle).toBeGreaterThan(5.06);
      }
    }
  });

  it('fills both Catapult pods with the reviewed C1 LRM-15 faces, down to every vertex', () => {
    const c1 = catapult.assemblies.find((a) => a.stockId === catapult.body.id)!;
    const hardware = placeSeatPiecesAtRest(
      catapult,
      level,
      c1.occupants,
    ).flatMap((s) => s.pieces.flatMap((p) => p.mesh));
    const result = assembleCustomMount({
      ...input,
      loadout: [weapon(L.LEFT_ARM, 'LRM 15'), weapon(L.RIGHT_ARM, 'LRM 15')],
    });
    expect(result.placements).toHaveLength(2);
    // A frame rotation and the recipe's Euler rotation may produce opposite
    // signs on zero normals. Compare every component numerically, without
    // rounding or changing any stock digest.
    const expected = merge(hardware);
    expect(result.surfaces).toHaveLength(expected.length);
    for (const [i, surface] of expected.entries()) {
      const actual = result.surfaces[i];
      expect(actual.group).toBe(surface.group);
      expect(actual.material).toBe(surface.material);
      for (const key of ['positions', 'indices', 'normals'] as const) {
        const values = actual[key];
        expect(values).toHaveLength(surface[key].length);
        expect(values.findIndex((v, j) => v !== surface[key][j])).toBe(-1);
      }
    }
  });

  it.each([
    { table: pod, id: 'left-pod', location: L.LEFT_ARM },
    { table: pod, id: 'right-pod', location: L.RIGHT_ARM },
    { table: panther, id: 'centre-face', location: L.CENTER_TORSO },
  ])(
    'fits launcher swaps inside the reviewed $id opening',
    ({ table, id, location }) => {
      const seat = table.hardpoints.find((h) => h.id === id)!;
      const recipe = recipes.find((r) => r.body.id === table.chassisId)!;
      const faces = recipe.carriers
        .filter((c) => seat.allowed?.includes(c.id))
        .flatMap((c) => c.primitives)
        .filter((p) => p.kind === 'face');
      const width = Math.max(...faces.map((f) => f.width));
      const height = Math.max(...faces.map((f) => f.height));
      const front = faces[0].front;
      expect(seat.podFace).toEqual({ width, height, front });
      if (seat.anchor.kind !== HardpointAnchorKind.SEAT) throw Error(id);
      const local = invertFrame(seat.anchor.rest);
      for (const name of ['LRM 5', 'LRM 10', 'LRM 15', 'LRM 20', 'SRM 6']) {
        const result = assembleCustomMount({
          ...input,
          table: { ...table, hardpoints: [seat] },
          loadout: [weapon(location, name)],
        });
        expect(result.placements).toHaveLength(1);
        const points = result.surfaces.flatMap(({ positions: v }) =>
          Array.from({ length: v.length / 3 }, (_, i) =>
            applyFrame(local, [v[3 * i], v[3 * i + 1], v[3 * i + 2]]),
          ),
        );
        for (const [axis, span] of [
          [0, width],
          [2, height],
        ] as const) {
          const coords = points.map((p) => p[axis]);
          expect(Math.min(...coords)).toBeCloseTo(-span / 2, 2);
          expect(Math.max(...coords)).toBeCloseTo(span / 2, 2);
        }
        const depths = points.map((p) => p[1]);
        expect(Math.min(...depths)).toBeLessThan(0);
        // Bevel and fastener heads may protrude just beyond the face.
        expect(Math.max(...depths)).toBeGreaterThanOrEqual(front);
        expect(Math.max(...depths)).toBeLessThan(front + 0.11);
      }
    },
  );

  it('keeps separate launchers on a shared pod and drops both with the arm', () => {
    const left = pod.hardpoints.find((h) => h.id === 'left-pod')!;
    const table = { ...pod, hardpoints: [left] };
    const loadout = [
      weapon(L.LEFT_ARM, 'LRM 15'),
      weapon(L.LEFT_ARM, 'SRM 6', 1),
    ];
    const result = assembleCustomMount({ ...input, table, loadout });
    expect(result.placements.map((p) => p.instanceId)).toEqual(
      loadout.map((m) => m.instanceId),
    );
    if (left.anchor.kind !== HardpointAnchorKind.SEAT) throw Error(left.id);
    const center = left.anchor.rest.origin[0];
    let crossesMidline = false;
    for (const { indices, positions } of result.surfaces) {
      for (let i = 0; i < indices.length; i += 3) {
        const xs = [0, 1, 2].map((j) => positions[3 * indices[i + j]] - center);
        if (Math.min(...xs) < -1e-5 && Math.max(...xs) > 1e-5)
          crossesMidline = true;
      }
    }
    expect(crossesMidline).toBe(false);
    const lost = assembleCustomMount({
      ...input,
      table,
      loadout,
      omittedSections: [left.section],
    });
    expect(lost.placements).toEqual([]);
    expect(lost.emptyCovers).toEqual([]);
    expect(lost.surfaces).toHaveLength(0);
  });
});
