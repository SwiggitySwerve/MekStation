/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry, LatheGeometry, Vector2 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { frameErrors } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { barrelAxis, barrelSupport } from '../gallery/barrelAxis';
import { barrelAxesAgree } from '../gallery/barrels';
import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { supported } from '../gallery/stripCandidates';
import { stripMesh, type IStripMesh } from '../gallery/stripMesh';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function levels(id: string, model: string, group: G) {
  const {
    jobs: [job],
    directory,
  } = readGalleryJobs([id]);
  const asset = job.body.models.find((m) => m.id === model)!;
  const mesh = (level: 'studio' | 'board') =>
    stripMesh(readGalleryLevel(asset, level, directory), group);
  return { studio: mesh('studio'), board: mesh('board') };
}

function candidate(mesh: IStripMesh, shell: number) {
  const { lo, hi } = mesh.shells[shell];
  const height = Math.max(...mesh.shells.map((s) => s.hi[2]));
  // Paired lenses use the retaining housing as their support.
  return supported(mesh, { kind: 'shell', shell, lo, hi }, 1, height, true)!;
}

function jacket(
  sign: number,
  shape: 'open' | 'filled' | 'sloped' | 'no-bevel',
) {
  const outline = [
    [0, -0.5],
    [1, -0.5],
    [1, 9],
    [0.49, 9.25],
    [0.47, shape === 'no-bevel' ? 9.3 : 9.84],
    [0.4, 10],
    [0.3, 10],
    [0.3, shape === 'filled' ? 10 : 9.2],
    [0, shape === 'filled' ? 10 : shape === 'sloped' ? 9.1 : 9.2],
  ];
  const barrel = new LatheGeometry(
    outline.map(([r, y]) => new Vector2(r, y)),
    24,
  );
  const plate = new BoxGeometry(6, 2, 6).translate(0, -1, 0);
  const mesh = stripMesh(
    [barrel, plate].map((g) => {
      if (sign < 0) g.rotateZ(Math.PI);
      return {
        group: G.Upper,
        material: M.Armor,
        positions: Float32Array.from(g.getAttribute('position').array),
        normals: Float32Array.from(g.getAttribute('normal').array),
        indices: Uint32Array.from(g.getIndex()!.array),
      };
    }),
    G.Upper,
  );
  const { lo, hi } = mesh.shells[0];
  const c = supported(mesh, { kind: 'shell', shell: 0, lo, hi }, sign, 6)!;
  expect(c).toBeDefined();
  return barrelAxis(mesh, c, sign);
}

it.each([1, -1])(
  'requires a recessed floor, lip and bevel for a narrow jacket facing %s',
  (sign) => {
    const axis = jacket(sign, 'open')!;
    expect(axis).toBeDefined();
    expect(axis.frame.forward).toEqual([0, sign, 0]);
    expect(axis.reach).toBeCloseTo(10, 4);
    expect(axis.width).toBeCloseTo(2, 4);
    expect(jacket(sign, 'filled')).toBeUndefined();
    expect(jacket(sign, 'sloped')).toBeUndefined();
    expect(jacket(sign, 'no-bevel')).toBeUndefined();
  },
);

for (const [id, model, group, shells, pitch, reach] of [
  ['titan-ti-1a', 'titan-ti-1aj', G.Upper, [19, 26], -0.08388, 0.3],
  ['lich-uabm-2r', 'lich-uabm-2r', G.Lower, [57], 0, 2.04],
] as const) {
  itWithModels(
    'corroborates the buried ' +
      model +
      ' lenses without treating a solitary raised vertex as a bore',
    () => {
      const { studio, board } = levels(id, model, group);
      for (const shell of shells) {
        const source = barrelAxis(studio, candidate(studio, shell), 1)!;
        expect(source.frame.forward[2]).toBeCloseTo(pitch, 4);
        expect(source.reach).toBeCloseTo(reach, 2);
        const c = candidate(board, shell);
        expect(barrelAxis(board, c, 1)).toBeUndefined();
        const support = barrelSupport(board, c, 1)!;
        expect(support).toBeDefined();
        expect(frameErrors(support.frame)).toEqual([]);
        expect(barrelAxesAgree(source, support)).toBe(true);
        for (const patch of [
          { support: undefined },
          { insert: 0 },
          { fittings: [1] },
          { openings: 4 },
          { twin: true },
        ])
          expect(barrelSupport(board, { ...c, ...patch }, 1)).toBeUndefined();
      }
    },
  );
}

itWithModels(
  'withholds a tilted Titan plug if a sector of its recessed lens is missing',
  () => {
    const { board } = levels('titan-ti-1a', 'titan-ti-1aj', G.Upper);
    const c = candidate(board, 19);
    const positions = board.positions.slice();
    let changed = 0;
    for (let i = 0; i < positions.length; i += 3) {
      if (
        Math.abs(positions[i] - 20.45892) < 0.0001 &&
        Math.abs(positions[i + 1] - 11.94252) < 0.0001 &&
        Math.abs(positions[i + 2] - 30.9053) < 0.0001
      ) {
        positions[i + 1] -= 0.3;
        changed++;
      }
    }
    expect(changed).toBe(1);
    expect(barrelSupport({ ...board, positions }, c, 1)).toBeUndefined();
  },
);

itWithModels(
  'measures all five separate Silver Fox Magshots but refuses the asymmetric multi-tip chin',
  () => {
    const { studio, board } = levels(
      'silver-fox-svr-5x',
      'silver-fox-svr-5y',
      G.Upper,
    );
    for (const shell of [45, 48, 49, 50, 51]) {
      const top = candidate(studio, shell);
      const low = candidate(board, shell);
      const source = barrelAxis(studio, top, 1)!;
      expect(source).toBeDefined();
      expect(source.reach).toBeCloseTo(7.03878, 4);
      expect(source.width).toBeLessThan(top.width * 0.85);
      expect(source.height).toBeLessThan(top.height * 0.85);
      expect(source.frame.forward).toEqual([0, 1, 0]);
      expect(barrelAxis(board, low, 1)).toBeUndefined();
      const support = barrelSupport(board, low, 1)!;
      expect(support).toBeDefined();
      expect(barrelAxesAgree(source, support)).toBe(true);
      expect(
        barrelSupport(board, { ...low, support: undefined }, 1),
      ).toBeUndefined();
    }
    for (const mesh of [studio, board]) {
      const chin = candidate(mesh, 9);
      expect(barrelAxis(mesh, chin, 1)).toBeUndefined();
      expect(barrelSupport(mesh, chin, 1)).toBeUndefined();
    }
  },
);

itWithModels(
  'recovers tilted Lich fluted shafts from the board edges and face, independently on each side',
  () => {
    const { studio, board } = levels('lich-uabm-2r', 'lich-uabm-2r', G.Lower);
    for (const shell of [51, 55]) {
      const source = barrelAxis(studio, candidate(studio, shell), 1)!;
      const low = candidate(board, shell);
      expect(barrelAxis(board, low, 1)).toBeUndefined();
      const support = barrelSupport(board, low, 1)!;
      expect(support).toBeDefined();
      expect(frameErrors(support.frame)).toEqual([]);
      expect(barrelAxesAgree(source, support)).toBe(true);
      const insert = shell === 51 ? 62 : 63;
      expect(barrelSupport(board, { ...low, insert }, 1)).toEqual(support);
      for (const wrong of [shell, 0, insert === 62 ? 63 : 62, 9999])
        expect(
          barrelSupport(board, { ...low, insert: wrong }, 1),
        ).toBeUndefined();
      const shells = board.shells.map((part): IStripMesh['shells'][number] =>
        part.id === insert
          ? { ...part, hi: [part.hi[0], low.hi[1] - 0.1, part.hi[2]] }
          : part,
      );
      expect(
        barrelSupport({ ...board, shells }, { ...low, insert }, 1),
      ).toBeUndefined();
      expect(support.frame.forward[0]).toBeCloseTo(
        shell === 51 ? -0.00312 : 0.00312,
        4,
      );
      expect(support.frame.forward[2]).toBeCloseTo(0.00162, 4);
      expect(support.width).toBeCloseTo(1.709, 2);
      expect(
        barrelSupport(board, { ...low, support: undefined }, 1),
      ).toBeUndefined();
      // Move one tip point next to the other without changing the measured
      // shaft or the bevel. One surviving sector cannot corroborate a lip.
      const positions = board.positions.slice();
      const vertices = new Set(
        board.shells[shell].triangles.flatMap((f) =>
          Array.from(board.indices.slice(3 * f, 3 * f + 3)),
        ),
      );
      const lip = [...vertices].filter(
        (v) => Math.abs(positions[3 * v + 1] - low.hi[1]) < 0.0001,
      );
      expect(lip).toHaveLength(2);
      const [first, second] = lip;
      positions[3 * first] = positions[3 * second] + 0.002;
      positions[3 * first + 2] = positions[3 * second + 2];
      expect(barrelSupport({ ...board, positions }, low, 1)).toBeUndefined();
    }
  },
);

itWithModels(
  'passes all four Lich axes through the actual lined socket selection',
  async () => {
    const id = 'lich-uabm-2r';
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const roster = await readGalleryRoster(id, C.QUAD);
    const print = selectGalleryPrint(
      job,
      recipes,
      new Map([[id, roster]]),
      directory,
    );
    for (const level of [print.studio, print.board]) {
      expect(level.paired).toHaveLength(4);
      expect(level.paired.filter((p) => p.axis)).toHaveLength(4);
    }
  },
  30000,
);
