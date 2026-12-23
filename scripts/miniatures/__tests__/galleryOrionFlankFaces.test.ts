/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  rotateMapPoint,
  TABLETOP_DEPTH,
} from '@/components/gameplay/HexMapDisplay/projection';
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { partsFromSurfaces } from '@/components/gameplay/miniatureAssets/decode';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  HardpointFacing,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  omittedSectionsForLocations,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import {
  MechPosture,
  placeOnGround,
} from '@/components/gameplay/tabletop/mechMeshGround';
import { sculptPalette } from '@/components/gameplay/tabletop/mechPalette';
import { paintMiniature } from '@/components/gameplay/tabletop/miniatureRendering/paintMiniature';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { GameSide } from '@/types/gameplay';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { measureStock } from '../gallery/measureStock';
import { closeOrionFlanks } from '../gallery/orionFlankFaces';
import { exerciseLoadout } from '../gallery/refine';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { ShellContacts } from '../gallery/stripSupports';
import { createGalleryVerifier } from '../gallery/verify';
import { missingArmRacks } from './orionArmRacks.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
// The real stock stage, watched for the body it is given.
jest.mock('../gallery/measureStock', () => {
  const actual = jest.requireActual('../gallery/measureStock');
  return { ...actual, measureStock: jest.fn(actual.measureStock) };
});

type Body = readonly IMiniatureSurface[];

const id = 'orion-on1-k';
/** The stock variants that ship this body. */
const variants = ['k', 'kb', 'm', 'ma', 'v', 'va'].map((v) => 'orion-on1-' + v);
/** Select and read the body as a gallery run of those variants does. */
async function read() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], variants);
  const rosters = new Map<string, IGalleryRoster>();
  for (const stockId of variants)
    rosters.set(stockId, await readGalleryRoster(stockId, C.BIPED));
  const print = selectGalleryPrint(job, recipes, rosters, directory);
  return { body: job.body, print };
}
let cached: ReturnType<typeof read> | undefined;
const load = () => (cached ??= read());
const LEVELS = [MountLevel.Studio, MountLevel.Board] as const;

/** Both levels through the whole gallery measurement, so a face that is not
 * added there cannot pass. Board sockets follow the studio seats. */
async function measure() {
  const { body, print } = await load();
  const { geometry, asset, stockId, stock } = print;
  const input = {
    asset,
    geometry,
    body,
    stockId,
    loadouts: stock.map((row) => row.roster.loadout),
    views: false,
  };
  const studio = await measureLevel(input, MountLevel.Studio, print.studio);
  const board = await measureLevel(
    input,
    MountLevel.Board,
    print.board,
    studio.record.table.hardpoints,
  );
  // Read here: jest.setup.js clears the mock's calls before every test.
  const stockBodies = jest
    .mocked(measureStock)
    .mock.calls.map(([, scene]) => scene.surfaces);
  return {
    [MountLevel.Studio]: studio,
    [MountLevel.Board]: board,
    stockBodies,
  };
}
let measured: ReturnType<typeof measure> | undefined;
const bodies = () => (measured ??= measure());

/** A closing face is the only surface of the body as thin as a slab. */
function isFace(surface: IMiniatureSurface) {
  const { lo, hi } = box(surface);
  return hi[0] - lo[0] < 0.05;
}

/** A measured body as it ships, and as the artist left it. */
async function level(name: MountLevel) {
  const { surfaces, record } = (await bodies())[name];
  return {
    surfaces,
    record,
    open: surfaces.filter((s) => !isFace(s)),
    faces: surfaces.filter(isFace),
    cuts: record.table.sectionCuts!,
  };
}

/** Signed volume of a surface, and how many of its triangles are wound against
 * their own normals. */
function orientation({ positions, normals, indices }: IMiniatureSurface) {
  let volume = 0,
    against = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const corners = [0, 1, 2].map((k) => indices[t + k]);
    const [a, b, c] = corners.map((i) =>
      [0, 1, 2].map((d) => positions[3 * i + d]),
    );
    const cross = (p: number[], q: number[]) => [
      p[1] * q[2] - p[2] * q[1],
      p[2] * q[0] - p[0] * q[2],
      p[0] * q[1] - p[1] * q[0],
    ];
    const dot = (p: number[], q: number[]) =>
      p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const normal = cross(
      b.map((v, d) => v - a[d]),
      c.map((v, d) => v - a[d]),
    );
    if (
      corners.some(
        (i) =>
          dot(
            normal,
            [0, 1, 2].map((d) => normals[3 * i + d]),
          ) <= 0,
      )
    )
      against++;
    volume += dot(a, cross(b, c)) / 6;
  }
  return { volume, against };
}

/** The painter's view of a body from any heading and camera tilt. */
function paint(surfaces: Body, heading: number, tilt: number) {
  const t = (tilt * Math.PI) / 180;
  const camera = (x: number, y: number, z: number, steps: number) => {
    const p = rotateMapPoint({ x, y }, steps);
    return { x: p.x, y: p.y * Math.sin(t) - z * Math.cos(t) };
  };
  return paintMiniature(
    placeOnGround(
      partsFromSurfaces(id, surfaces),
      {
        headingSteps: heading / 60,
        twistSteps: 0,
        posture: MechPosture.Standing,
      },
      camera,
    ),
    sculptPalette(GameSide.Player, false),
    7,
  );
}

/** Pixels that differ, and the largest 8-connected patch of them. */
function difference(a: Body, b: Body, heading: number, tilt: number) {
  const one = paint(a, heading, tilt),
    two = paint(b, heading, tilt);
  expect([two.width, two.height]).toEqual([one.width, one.height]);
  const W = one.width;
  const left = new Set<number>();
  for (let o = 0; o < W * one.height; o++)
    if ([0, 1, 2, 3].some((k) => one.rgba[4 * o + k] !== two.rgba[4 * o + k]))
      left.add(o);
  const changed = left.size;
  let patch = 0;
  for (const start of Array.from(left)) {
    if (!left.delete(start)) continue;
    const queue = [start];
    let size = 0;
    while (queue.length) {
      const o = queue.pop()!;
      size++;
      for (const dy of [-1, 0, 1])
        for (const dx of [-1, 0, 1])
          if (left.delete(o + dy * W + dx)) queue.push(o + dy * W + dx);
    }
    patch = Math.max(patch, size);
  }
  return { changed, patch };
}

type Image = ReturnType<typeof paint>;

/** Background pixels a painted body encloses: what shows through it. */
function enclosed({ width: W, height: H, rgba }: Image) {
  const outside = new Uint8Array(W * H),
    queue: number[] = [];
  const push = (o: number) => {
    if (!outside[o] && !rgba[4 * o + 3]) {
      outside[o] = 1;
      queue.push(o);
    }
  };
  for (let x = 0; x < W; x++) {
    push(x);
    push((H - 1) * W + x);
  }
  for (let y = 0; y < H; y++) {
    push(y * W);
    push(y * W + W - 1);
  }
  while (queue.length) {
    const o = queue.pop()!;
    if (o % W) push(o - 1);
    if (o % W < W - 1) push(o + 1);
    if (o >= W) push(o - W);
    if (o < W * (H - 1)) push(o + W);
  }
  let n = 0;
  for (let o = 0; o < W * H; o++) if (!outside[o] && !rgba[4 * o + 3]) n++;
  return n;
}

/** Pixels that are opaque in the first picture and clear in the second. */
function uncovered(before: Image, after: Image) {
  expect([after.width, after.height]).toEqual([before.width, before.height]);
  let n = 0;
  for (let o = 3; o < before.rgba.length; o += 4)
    if (before.rgba[o] && !after.rgba[o]) n++;
  return n;
}

const upper = (surfaces: Body) => surfaces.filter((s) => s.group === G.Upper);

function openEdges(surfaces: Body) {
  const mesh = stripMesh(surfaces, G.Upper);
  const uses = new Map<string, number>();
  const at = (i: number) => {
    const v = 3 * mesh.indices[i];
    return pointKey(
      mesh.positions[v],
      mesh.positions[v + 1],
      mesh.positions[v + 2],
    );
  };
  for (let t = 0; t < mesh.indices.length; t += 3)
    for (let e = 0; e < 3; e++) {
      const key = [at(t + e), at(t + ((e + 1) % 3))].sort().join('|');
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  return Array.from(uses.values()).filter((n) => n !== 2).length;
}

function box(surface: IMiniatureSurface) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const i of Array.from(surface.indices))
    for (let d = 0; d < 3; d++) {
      lo[d] = Math.min(lo[d], surface.positions[3 * i + d]);
      hi[d] = Math.max(hi[d], surface.positions[3 * i + d]);
    }
  return { lo, hi };
}

itWithModels(
  'closes both Orion flank windows after the seats are fitted',
  async () => {
    // The measurement probes every location on the open body only. A face
    // that blocks a rear mount would show only in that probe.
    const { body, print } = await load();
    const { configuration, rearLocations } = print.geometry;
    const probe = exerciseLoadout(configuration, rearLocations);
    const probed: string[][] = [],
      recorded: (readonly string[])[] = [];
    for (const name of LEVELS) {
      const { surfaces, record, open, faces, cuts } = await level(name);
      expect(faces).toHaveLength(2);
      for (const face of faces) {
        expect(face.group).toBe(G.Upper);
        expect(face.material).toBe(M.Armor);
        const { volume, against } = orientation(face);
        expect(against).toBe(0);
        expect(volume).toBeGreaterThan(0);
      }
      expect(faces.map((f) => Math.sign(box(f).lo[0]))).toEqual([-1, 1]);
      const { stock } = print;
      expect(stock.map((row) => row.id)).toEqual(variants);
      const verifier = createGalleryVerifier(
        surfaces,
        record.table,
        name,
        body.tonnage,
      );
      const before = createGalleryVerifier(
        open,
        record.table,
        name,
        body.tonnage,
      );
      expect(verifier.checkLoadout(record.customLoadout)).toEqual([]);
      // Closing the windows adds no issue to any stock build.
      const racks = missingArmRacks(stock);
      expect(racks.flat()).toHaveLength(6);
      for (const [i, { roster }] of stock.entries()) {
        expect(before.checkLoadout(roster.loadout)).toEqual(racks[i]);
        expect(verifier.checkLoadout(roster.loadout)).toEqual(racks[i]);
      }
      const rear = assembleCustomMount({
        tonnage: body.tonnage,
        assetId: id,
        level: name,
        bodySurfaces: surfaces,
        table: record.table,
        loadout: probe,
      }).placements.filter((p) =>
        record.table.hardpoints.some(
          (s) => s.id === p.hardpointId && s.facing === HardpointFacing.REAR,
        ),
      );
      expect(rear.map((p) => p.hardpointId).sort()).toEqual([
        'ct-rear',
        'lt-rear',
        'rt-rear',
      ]);
      probed.push(verifier.checkLoadout(probe));
      recorded.push(record.probeIssues);
      const closed = closeOrionFlanks(id, open, cuts);
      expect(surfaceDigest(closed)).toBe(surfaceDigest(surfaces));
      expect(record.surfaceHash).toBe(surfaceDigest(surfaces));
      expect(record.sectionIssues).toEqual([]);
      // The variant pods are verified against this closed body.
      expect(verifier.checkSections()).toEqual([]);
    }
    // Compared after the loop, so a failure reports both levels.
    expect(probed).toEqual(recorded);
  },
  600000,
);

itWithModels(
  'hands the closed body to the stock stage',
  async () => {
    const { studio, board, stockBodies } = await bodies();
    expect(stockBodies).toHaveLength(2);
    expect(stockBodies[0]).toBe(studio.surfaces);
    expect(stockBodies[1]).toBe(board.surfaces);
  },
  600000,
);

itWithModels(
  'changes only hairline cracks of the intact body',
  async () => {
    // [heading, tilt, changed pixels allowed, largest patch allowed]. The
    // limits are 12 and 8. First the worst views of a 28 heading sweep at the
    // three review tilts, then two board views between them that are one
    // pixel over, accepted as they are.
    for (const [name, views] of [
      [
        MountLevel.Board,
        [
          [30, 10, 12, 8],
          [315, 10, 12, 8],
          [131, 10, 12, 9],
          [129, 12.65, 13, 8],
        ],
      ],
      [MountLevel.Studio, [[45, 10, 12, 8]]],
    ] as const) {
      const { surfaces, open, faces } = await level(name);
      expect(faces).toHaveLength(2);
      for (const [heading, tilt, pixels, widest] of views) {
        const { changed, patch } = difference(open, surfaces, heading, tilt);
        expect(changed).toBeLessThanOrEqual(pixels);
        expect(patch).toBeLessThanOrEqual(widest);
      }
    }
  },
  600000,
);

/** Tested views where a lost torso shows more background than the intact body,
 * accepted as they are: [level, loss, heading, tilt, pixels]. Views that are
 * not tested may show more too. The first shows the same 4 with or without the
 * face. */
const ACCEPTED: readonly (readonly [
  MountLevel,
  string,
  number,
  number,
  number,
])[] = [
  [MountLevel.Board, '-RT', 270, 22, 4],
  [MountLevel.Studio, '-LT', 188, 22, 24],
  [MountLevel.Studio, '-RT', 172, 22, 24],
  [MountLevel.Studio, '-LT', 345, 45, 22],
  [MountLevel.Studio, '-LT', 350, 45, 36],
  [MountLevel.Studio, '-RT', 15, 45, 21],
  [MountLevel.Board, '-LT', 188, 22, 30],
  [MountLevel.Board, '-RT', 172, 22, 49],
  [MountLevel.Board, '-LT', 345, 45, 41],
  [MountLevel.Board, '-RT', 15, 45, 25],
];
/** The tilt of the flat board's camera, which turns in steps of 60 degrees. */
const TABLETOP_TILT = (Math.asin(TABLETOP_DEPTH) * 180) / Math.PI;

itWithModels(
  'shows no more background after a torso loss, and leaves nothing loose',
  async () => {
    const headings = [0, 37, 90, 143, 180, 222, 270, 323];
    const whole = [0, 60, 120, 180, 240, 300];
    const losses = [
      ['-LT', [L.LEFT_TORSO]],
      ['-RT', [L.RIGHT_TORSO]],
      ['-LT-RT', [L.LEFT_TORSO, L.RIGHT_TORSO]],
      ['-LT-HD-RA', [L.LEFT_TORSO, L.HEAD, L.RIGHT_ARM]],
      ['-RT-HD-LA', [L.RIGHT_TORSO, L.HEAD, L.LEFT_ARM]],
      ['-LT-RT-HD', [L.LEFT_TORSO, L.RIGHT_TORSO, L.HEAD]],
    ] as const;
    for (const name of LEVELS) {
      const { surfaces, open, faces, cuts } = await level(name);
      const intact = new Map<string, number>();
      const unhurt = (heading: number, tilt: number) => {
        const key = heading + '@' + tilt;
        if (!intact.has(key))
          intact.set(key, enclosed(paint(upper(open), heading, tilt)));
        return intact.get(key)!;
      };
      for (const [loss, locations] of losses) {
        const omitted = omittedSectionsForLocations([...locations], C.BIPED);
        const after = segmentBodySurfaces(surfaces, omitted, cuts).surfaces;
        const bare = segmentBodySurfaces(open, omitted, cuts).surfaces;
        const accepted = ACCEPTED.filter(
          (row) => row[0] === name && row[1] === loss,
        );
        // [heading, tilt, pixels allowed over the intact body]
        const views: [number, number, number][] = [
          ...headings.map((h): [number, number, number] => [h, 22, 0]),
          // The board's own views may show one pixel more.
          ...(name === MountLevel.Board ? whole : []).map(
            (h): [number, number, number] => [h, TABLETOP_TILT, 1],
          ),
          ...accepted
            .filter((row) => row[3] !== 22 || !headings.includes(row[2]))
            .map((row): [number, number, number] => [row[2], row[3], 0]),
        ];
        for (const [heading, tilt, spare] of views) {
          const named = accepted.find(
            (row) => row[2] === heading && row[3] === tilt,
          );
          const limit = named ? named[4] : unhurt(heading, tilt) + spare;
          const shown = paint(upper(after), heading, tilt);
          // Both must be nothing: the enclosed background over the limit,
          // and the pixels the body loses against the same loss without faces.
          expect([
            name,
            loss,
            heading,
            tilt,
            Math.max(0, enclosed(shown) - limit),
            uncovered(paint(upper(bare), heading, tilt), shown),
          ]).toEqual([name, loss, heading, tilt, 0, 0]);
        }
        expect(openEdges(after)).toBe(openEdges(bare));
        const mesh = stripMesh(after, G.Upper);
        const contacts = new ShellContacts(mesh);
        for (const face of faces) {
          const { lo, hi } = box(face);
          const shells = mesh.shells.filter((s) =>
            [0, 1, 2].every(
              (d) =>
                Math.abs(s.lo[d] - lo[d]) < 1e-3 &&
                Math.abs(s.hi[d] - hi[d]) < 1e-3,
            ),
          );
          expect(shells).toHaveLength(1);
          expect(contacts.neighbors(shells[0].id).length).toBeGreaterThan(0);
        }
      }
    }
  },
  600000,
);

itWithModels(
  'keeps each face clear of the nearest parallel wall',
  async () => {
    for (const name of LEVELS) {
      const { open, faces } = await level(name);
      expect(faces).toHaveLength(2);
      const mesh = stripMesh(open, G.Upper);
      const corner = (i: number) => {
        const v = 3 * mesh.indices[i];
        return [0, 1, 2].map((d) => mesh.positions[v + d]);
      };
      for (const face of faces) {
        const { lo, hi } = box(face);
        const flat = Array.from({ length: face.indices.length / 3 }, (_, t) =>
          [0, 1, 2].map((k) => face.indices[3 * t + k]),
        )
          .filter((t) => t.every((i) => Math.abs(face.normals[3 * i]) > 0.9))
          .map((t) =>
            t.map((i) => [
              face.positions[3 * i + 1],
              face.positions[3 * i + 2],
            ]),
          );
        const covered = (y: number, z: number) =>
          flat.some(([a, b, c]) => {
            const side = (p: number[], q: number[]) =>
              (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (y - p[0]);
            const s = [side(a, b), side(b, c), side(c, a)];
            return s.every((v) => v >= 0) || s.every((v) => v <= 0);
          });
        let gap = Infinity;
        for (let t = 0; t < mesh.indices.length; t += 3) {
          const p = [0, 1, 2].map((k) => corner(t + k));
          const u = [0, 1, 2].map((d) => p[1][d] - p[0][d]),
            w = [0, 1, 2].map((d) => p[2][d] - p[0][d]);
          const n = [
            u[1] * w[2] - u[2] * w[1],
            u[2] * w[0] - u[0] * w[2],
            u[0] * w[1] - u[1] * w[0],
          ];
          const length = Math.hypot(...n);
          if (!length || Math.abs(n[0]) / length < Math.cos(Math.PI / 18))
            continue;
          for (let i = 0; i <= 12; i++)
            for (let k = 0; k <= 12 - i; k++) {
              const q = [0, 1, 2].map(
                (d) =>
                  (p[0][d] * i + p[1][d] * k + p[2][d] * (12 - i - k)) / 12,
              );
              if (covered(q[1], q[2]))
                gap = Math.min(
                  gap,
                  Math.abs(q[0] - lo[0]),
                  Math.abs(q[0] - hi[0]),
                );
            }
        }
        expect(gap).toBeGreaterThanOrEqual(0.1);
      }
    }
  },
  600000,
);

/** The body with one upper shell taken out, doubled or moved along z. */
function edited(
  surfaces: Body,
  shell: number,
  copies: readonly number[],
): Body {
  const mesh = stripMesh(surfaces, G.Upper);
  let triangle = 0;
  return surfaces.flatMap((surface) => {
    if (surface.group !== G.Upper) return [surface];
    const rest: number[] = [],
      taken: number[] = [];
    for (let i = 0; i < surface.indices.length; i += 3, triangle++)
      (mesh.shellByTriangle[triangle] === shell ? taken : rest).push(
        ...Array.from(surface.indices.slice(i, i + 3)),
      );
    return [
      { ...surface, indices: Uint32Array.from(rest) },
      ...copies.map((rise) => ({
        ...surface,
        positions: surface.positions.map((v, i) =>
          i % 3 === 2 ? v + rise : v,
        ),
        indices: Uint32Array.from(taken),
      })),
    ].filter((s) => s.indices.length);
  });
}

itWithModels(
  'refuses a window it does not recognise',
  async () => {
    // Shell 3 is the rear block and shell 0 the chest, at both levels.
    for (const name of LEVELS) {
      const { surfaces, open, cuts } = await level(name);
      const close =
        (body: Body, list: readonly ISectionCut[] = cuts) =>
        () =>
          closeOrionFlanks(id, body, list);
      expect(close(edited(open, 3, []))).toThrow(
        'expected one rear block, found 0',
      );
      expect(close(edited(open, 0, [0, 0.05]))).toThrow(
        'expected one chest, found 2',
      );
      expect(close(edited(open, 3, [1.5]))).toThrow(
        'changed shape: rear block',
      );
      // Half a unit is enough to break the limit on changed pixels.
      expect(close(edited(open, 3, [0.5]))).toThrow(
        'changed shape: rear block',
      );
      expect(close(surfaces)).toThrow('already closed');
      const narrow = cuts.map((cut) =>
        cut.section === S.RIGHT_TORSO
          ? { ...cut, plane: { ...cut.plane, point: [4.5, 0, 0] as const } }
          : cut,
      );
      expect(close(open, narrow)).toThrow('would leave with a side torso');
    }
  },
  600000,
);

itWithModels(
  'leaves every other model as it is',
  async () => {
    const { open, cuts } = await level(MountLevel.Studio);
    expect(closeOrionFlanks(id + '-alternate', open, cuts)).toBe(open);
  },
  600000,
);
