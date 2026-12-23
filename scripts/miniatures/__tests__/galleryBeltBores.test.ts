/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Vector3 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { BodyRegion } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { profileCells } from '@/components/gameplay/miniatureAssets/weapons/podProfile';
import {
  applyFrame,
  invertFrame,
  rotateDirection,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { validateSeatGeometry } from '@/components/gameplay/miniatureHierarchy/hardpointGeometry';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { fitBeltBores } from '../gallery/beltBores';
import { prepareBody } from '../gallery/prepare';
import { printedPart } from '../gallery/printedInsert';
import { checkRegistration } from '../gallery/registration';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 80;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

it('rejects malformed and unbounded parallel holes without changing plain inserts', () => {
  const plate = {
    outline: [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ],
    wells: [{ x: 0, z: 0, radius: 0.3 }],
  };
  expect(isPodProfile(plate)).toBe(true);
  for (const boreSlope of [
    null,
    [1],
    [0, 0],
    [0, Infinity],
    [0, NaN],
    [1, 1],
    [0.2, 0, 0],
    ['1', 0],
  ])
    expect(isPodProfile({ ...plate, boreSlope })).toBe(false);
});

it('follows sloped printed rows only when the whole bank agrees', () => {
  const outline = [
    [-2.2, -5],
    [2.2, -5],
    [2.2, 5],
    [-2.2, 5],
  ] as const;
  const wells = [3.6, 1.8, 0, -1.8, -3.6].flatMap((z) =>
    [0, 1.2, -1.2].map((x) => ({ x, z: z + x / 10, radius: 0.5 })),
  );
  const face = { outline, wells, boreSlope: [0.2, -0.5] as const };
  const style = 'missile.lrm.s3.r20';
  const cells = profileCells(face, style, BodyRegion.Torso);
  expect(cells).toHaveLength(20);
  expect(cells[1].x).toBeCloseTo(-0.4);
  expect(cells[1].z).toBeCloseTo(3.56);
  const shifted = wells.map((w, i) => (i ? w : { ...w, z: w.z + 0.65 }));
  const ambiguous = { ...face, wells: shifted };
  expect(isPodProfile(ambiguous)).toBe(true);
  expect(profileCells(ambiguous, style, BodyRegion.Torso)).toEqual(
    profileCells({ outline }, style, BodyRegion.Torso),
  );
});

const id = 'hatamoto-kaeru-htm-35x';
const getPrint = galleryPrintFixture(id);
let candidate: ReturnType<typeof prepareBody> | undefined;
function getCandidate() {
  if (!candidate) {
    const { job, recipes, directory } = exactGalleryPrint(id);
    candidate = prepareBody(job, recipes, directory, false);
  }
  return candidate;
}

itWithModels(
  'keeps all five printed rows across both Kaeru plates when adding a fourth tube per row',
  async () => {
    const { record } = await getCandidate();
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { hardpoints } = record.levels[level].table;
      const radii: number[] = [];
      const slopes: number[][] = [];
      for (const name of ['rt-front', 'lt-front']) {
        const face = hardpoints.find((h) => h.id === name)!.podFace!.profile!;
        const printed = [...face.wells!].sort((a, b) => b.z - a.z);
        const cells = profileCells(
          face,
          'missile.lrm.s3.r20',
          BodyRegion.Torso,
        );
        for (const smaller of [
          'missile.lrm.s1.r5',
          'missile.lrm.s2.r10',
        ] as const)
          expect(profileCells(face, smaller, BodyRegion.Torso)).toEqual(
            profileCells({ outline: face.outline }, smaller, BodyRegion.Torso),
          );
        expect(printed).toHaveLength(15);
        expect(cells).toHaveLength(20);
        const heights = cells.map((c) => c.z);
        expect(Math.max(...heights) - Math.min(...heights)).toBeCloseTo(
          printed[0].z - printed[14].z,
          5,
        );
        radii.push(cells[0].radius);
        const angles: number[] = [];
        for (let i = 0; i < 5; i++) {
          const row = printed.slice(3 * i, 3 * i + 3).sort((a, b) => a.x - b.x);
          const [a, , b] = row;
          const first = cells[4 * i],
            last = cells[4 * i + 3];
          angles.push(Math.atan2(last.z - first.z, last.x - first.x));
          for (let j = 0; j < 4; j++) {
            const q = cells[4 * i + j];
            expect(q.x).toBeCloseTo(a.x + ((b.x - a.x) * j) / 3, 5);
            expect(q.z).toBeCloseTo(a.z + ((b.z - a.z) * j) / 3, 5);
            expect(q.radius).toBeGreaterThan(0.5);
          }
        }
        slopes.push(angles);
      }
      expect(radii[0]).toBeCloseTo(radii[1], 2);
      for (let i = 0; i < 5; i++) {
        expect(slopes[0][i]).toBeGreaterThan(0.09);
        expect(Math.abs(slopes[0][i] + slopes[1][i])).toBeLessThan(0.01);
      }
    }
  },
  120000,
);

itWithModels(
  'leaves a clear wrist alone and requires the board print to corroborate the studio drill',
  async () => {
    const { studio, board } = await getPrint();
    const full = stripMesh(studio.original, G.Upper);
    const coarse = stripMesh(board.original, G.Upper);
    const unchanged = fitBeltBores(full, coarse, studio.strip, board.strip);
    expect(unchanged?.high.surfaces).toBe(studio.strip.surfaces);
    expect(unchanged?.low.surfaces).toBe(board.strip.surfaces);
    // Fill one hole on the simplified print only. Leave the nominated
    // centers, plate tilt, shell identity and bounding box intact.
    const rack = board.strip.removals.find((r) => r.openings === 15)!;
    const shell = printedPart(coarse, rack)!;
    const { frame, wells } = rack.face!;
    const p = new Vector3(...applyFrame(frame, [wells![0].x, 0, wells![0].z]));
    const n = new Vector3(...frame.forward);
    const positions = coarse.positions.slice();
    for (const t of shell.triangles)
      for (let j = 0; j < 3; j++) {
        const v = coarse.indices[t * 3 + j] * 3;
        const q = new Vector3().fromArray(positions, v).sub(p);
        if (Math.hypot(q.x, q.z) < wells![0].radius * 1.6)
          positions[v + 1] -= q.dot(n) / n.y;
      }
    expect(
      fitBeltBores(full, { ...coarse, positions }, studio.strip, board.strip),
    ).toBeUndefined();
  },
  60000,
);

itWithModels(
  'keeps the angled Kaeru plates and drills parallel to the chassis with the entire left fist clear',
  async () => {
    const { record } = await getCandidate();
    const print = await getPrint();
    expect(record.modelId).toBe('hatamoto-kaeru-htm-35k');
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { table, stockPlacements, registrationIssues, sectionIssues } =
        record.levels[level];
      expect(registrationIssues).toEqual([]);
      expect(sectionIssues).toEqual([]);
      const body = stripMesh(print[level].strip.surfaces, G.Upper);
      for (const name of ['lt-front', 'rt-front']) {
        const seat = table.hardpoints.find((s) => s.id === name)!;
        const frame = seat.anchor.rest,
          face = seat.podFace!,
          profile = face.profile!;
        expect(frame.forward[2]).toBeGreaterThan(0.4);
        expect(profile.boreSlope).toBeDefined();
        const [sx, sz] = profile.boreSlope!;
        const direction = rotateDirection(frame, [sx, 1, sz]);
        expect(Math.hypot(direction[0], direction[2])).toBeLessThan(1e-6);
        expect(direction[1]).toBeGreaterThan(1);
        const reversed = {
          ...seat,
          podFace: {
            ...face,
            profile: { ...profile, boreSlope: [-sx, -sz] as const },
          },
        };
        const errors: string[] = [];
        validateSeatGeometry(reversed, name, errors);
        expect(errors).toContain(name + ': invalid launcher profile');
        expect(
          checkRegistration(
            print[level].paired,
            table.hardpoints.map((h) => (h === seat ? reversed : h)),
            stockPlacements,
          ),
        ).toContainEqual(
          expect.stringContaining('seat-collar:' + seat.location),
        );
        for (const style of [
          'missile.lrm.s2.r15',
          'missile.lrm.s3.r20',
        ] as const) {
          const cells = profileCells(profile, style, BodyRegion.Torso);
          const weapon = seatHardware(seat, [style], level, SIZING).weapons[0];
          const walls = weapon
            .filter((p) => p.material === M.Weapon)
            .flatMap((s) =>
              Array.from({ length: s.positions.length / 3 }, (_, i) =>
                applyFrame(invertFrame(frame), [
                  s.positions[i * 3],
                  s.positions[3 * i + 1],
                  s.positions[3 * i + 2],
                ]),
              ),
            );
          expect(cells).toHaveLength(style.endsWith('15') ? 15 : 20);
          for (const cell of cells) {
            const { x, z, radius } = cell;
            const p = new Vector3(...applyFrame(frame, [x, face.front, z]));
            for (let k = -1; k < 16; k++) {
              const r = k < 0 ? 0 : radius;
              const at = applyFrame(frame, [
                x + r * Math.cos((k * Math.PI) / 8),
                face.front,
                z + r * Math.sin((k * Math.PI) / 8),
              ]);
              expect(
                frontFace(body, undefined, at[0], at[2], 1).depth,
              ).toBeLessThan(at[1]);
            }
            const ring = walls.filter(
              ([a, b, c]) =>
                b < face.front - 0.2 * radius &&
                b > face.front - 0.8 * radius &&
                Math.hypot(a - x, c - z) < radius - 1e-4,
            );
            expect(ring.length).toBeGreaterThanOrEqual(
              level === MountLevel.Studio ? 16 : 8,
            );
            const axis = ring
              .reduce(
                (sum, q) => sum.add(new Vector3(...applyFrame(frame, q))),
                new Vector3(),
              )
              .divideScalar(ring.length);
            expect(Math.hypot(axis.x - p.x, axis.z - p.z)).toBeLessThan(0.001);
            expect(p.y - axis.y).toBeGreaterThan(radius / 2);
          }
        }
      }
    }
  },
  120000,
);
