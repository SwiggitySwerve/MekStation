/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { podOffset } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { diagonalGrid, pairedDiagonalBank } from '../gallery/diagonalBank';
import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'fire-falcon-prime';
itWithModels(
  'peels all eight solid Fire Falcon tips and fits two independently swappable fours on the same shoulder',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const { record, row } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe(id);
    for (const level of ['studio', 'board'] as const) {
      const { table, removals, damage, warnings } = record.levels[level];
      const roots = removals.filter((r) => r.location === L.LEFT_TORSO);
      expect(roots).toHaveLength(2);
      expect(warnings).not.toContain('strip-launcher:Left Torso:front:0/2');
      expect(warnings).toContain('strip-inferred:Left Torso:front:two-fours');
      const m = stripMesh(
        readGalleryLevel(job.asset, level, directory),
        G.Upper,
      );
      const seats = table.hardpoints.filter(
        (p) => p.location === L.LEFT_TORSO && p.facing === 'front',
      );
      expect(seats).toHaveLength(2);
      const centers = [];
      for (const s of seats) {
        expect(s.section).toBe(S.LEFT_TORSO);
        expect(s.anchor.rest.forward).toEqual([0, 1, 0]);
        const pod = s.podFace!;
        const { wells, ramp } = pod.profile!;
        expect(wells).toHaveLength(4);
        expect(ramp!.grade).toBeCloseTo(0.806, 2);
        for (const w of wells!) {
          const [x, y, z] = applyFrame(s.anchor.rest, [
            w.x,
            pod.front + podOffset(ramp, w.z),
            w.z,
          ]);
          expect(w.radius * s.anchor.rest.scale).toBeCloseTo(0.453, 2);
          // The original tip centers lie on a slightly curved casting. Its
          // board simplification shifts them backward by up to 0.06 model units.
          expect(
            Math.abs(frontFace(m, undefined, x, z, 1).depth - y),
          ).toBeLessThan(0.15);
          centers.push([x, z]);
        }
      }
      expect(centers).toHaveLength(8);
      centers.sort((a, b) => a[0] - b[0]);
      // Both rows climb toward the outer shoulder. A flat, doubled or
      // tilted-bore substitute cannot reproduce these four corner centers.
      for (const [i, x, z] of [
        [0, -11.831, 42.711],
        [1, -11.394, 43.977],
        [6, -8.565, 41.12],
        [7, -8.128, 42.386],
      ]) {
        expect(centers[i][0]).toBeCloseTo(x, 2);
        expect(centers[i][1]).toBeCloseTo(z, 2);
      }
      expect(damage.omittedSections).toContain(S.LEFT_TORSO);
      // The custom LRM 20 at table size has no room beside the second four.
      expect([...record.levels[level].customIssues].sort()).toEqual([
        'blocked:lt-front[0]',
        'collision:lt-front[0]/lt-front-2[plate0]',
      ]);
    }
    await expectListedGaps(record);
    expect(record.variants.length).toBe(13);
    expect(row.clear).toBe(
      record.variants.length - listedVariants(record).length,
    );
    expect(record.checks).toMatchObject({
      sections: true,
      registration: true,
      custom: false,
    });
  },
  120000,
);

it('rejects an extra, missing or shifted nose in a rolled four-by-two pattern', () => {
  const c = Math.cos(0.4),
    s = Math.sin(0.4);
  const tips = [-3, -1, 1, 3].flatMap((i) =>
    [-1, 1].map((j) => {
      const x = i * c - j * s,
        z = i * s + j * c;
      return new Vector3(15 + x, 3 - x * 0.3 - z * 0.7, 40 + z);
    }),
  );
  const grid = diagonalGrid(tips, 0.75);
  expect(grid?.faces).toHaveLength(2);
  expect(diagonalGrid(tips.slice(1), 0.75)).toBeUndefined();
  expect(diagonalGrid([...tips, tips[0]], 0.75)).toBeUndefined();
  for (const delta of [new Vector3(0, 0.6, 0), new Vector3(0.6, 0, 0)]) {
    const shifted = tips.map((p, i) => (i ? p : p.clone().add(delta)));
    expect(diagonalGrid(shifted, 0.75)).toBeUndefined();
  }
});

function triangleKeys(surfaces: readonly IMiniatureSurface[]) {
  return surfaces.flatMap((s) => {
    const point = (i: number) => s.positions.slice(3 * i, 3 * i + 3).join(',');
    const rows = [];
    for (let i = 0; i < s.indices.length; i += 3) {
      const ids = Array.from(s.indices.subarray(i, i + 3));
      rows.push({
        key: ids.map(point).join('/'),
        vertices: ids.map(
          (v) =>
            [point(v), s.normals.slice(3 * v, 3 * v + 3).join(',')] as const,
        ),
      });
    }
    return rows;
  });
}

itWithModels(
  'refuses to peel a bank when the coarse print loses one nose or the roster changes',
  async () => {
    const {
      jobs: [job],
      directory,
      recipes,
    } = readGalleryJobs([id]);
    const stock = await readGalleryRoster(id, C.BIPED);
    const { geometry, studio, board } = selectGalleryPrint(
      job,
      recipes,
      new Map([[id, stock]]),
      directory,
    );
    const high = stripGalleryWeapons(studio.original, geometry, stock.loadout);
    const low = stripGalleryWeapons(board.original, geometry, stock.loadout);
    const status = rosterStatus(stock, false);
    const pair = pairedDiagonalBank(high, low, geometry, status)!;
    expect(pair).toBeDefined();
    for (const [source, fitted] of [
      [high, pair.high],
      [low, pair.low],
    ]) {
      expect(fitted.removals.slice(0, -2)).toEqual(source.removals);
      // The irregular casting has one smooth replacement panel. A separate
      // normal per triangle produces a dark fan across the stripped shoulder.
      const original = new Set(triangleKeys(source.surfaces).map((t) => t.key));
      const caps = triangleKeys(fitted.surfaces).filter(
        (t) => !original.has(t.key),
      );
      const n = fitted.removals
        .slice(-2)
        .reduce((sum, r) => sum + r.capTriangles, 0);
      expect(caps).toHaveLength(n);
      expect(
        new Set(caps.flatMap((t) => t.vertices.map(([p, n]) => p + '/' + n)))
          .size,
      ).toBe(n + 2);
      expect(fitted.warnings).toEqual(
        expect.arrayContaining(
          source.warnings.filter((w) => !w.includes('Left Torso')),
        ),
      );
    }
    const root = pair.high.removals.find((r) => r.location === L.LEFT_TORSO)!;
    for (const side of [pair.high, pair.low]) {
      const mesh = stripMesh(side.surfaces, G.Upper);
      for (const rim of side.removals.filter(
        (r) => r.location === L.LEFT_TORSO,
      )) {
        const f = rim.face!;
        for (const w of f.wells!) {
          const [x, y, z] = applyFrame(f.frame, [
            w.x,
            podOffset(f.ramp, w.z),
            w.z,
          ]);
          expect(frontFace(mesh, undefined, x, z, 1).depth).toBeLessThan(
            y - w.radius / 2,
          );
        }
      }
    }
    const changed = low.surfaces.map((s) => {
      const p = s.positions.slice();
      for (let i = 0; i < p.length; i += 3)
        if (
          Math.hypot(p[i] + 11.394, p[i + 2] - 43.977) < 0.56 &&
          Math.abs(p[i + 1] - 0.297) < 0.15
        )
          p[i + 1] -= 0.25;
      return { ...s, positions: p };
    });
    expect(
      pairedDiagonalBank(high, { ...low, surfaces: changed }, geometry, status),
    ).toBeUndefined();
    const other = status.weapons.map((m) =>
      m.location === root.location ? { ...m, isRearMounted: true } : m,
    );
    expect(
      pairedDiagonalBank(high, low, geometry, { ...status, weapons: other }),
    ).toBeUndefined();
  },
  90000,
);
