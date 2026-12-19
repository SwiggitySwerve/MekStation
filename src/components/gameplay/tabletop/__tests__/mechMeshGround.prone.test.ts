/**
 * A prone miniature rests like a rigid body: it lies on a stable base, its
 * legs reach the ground and nothing sinks below it, even with a long forward
 * barrel. The oracle here measures the placed vertices and an area-weighted
 * shell centre of mass independently of the posture code.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { readFileSync } from 'node:fs';

import { boardScale } from '../../battleMiniatures/boardScale';
import { projectTabletopVertex } from '../../HexMapDisplay/tabletopProjection';
import {
  describeWithModels,
  itWithModels,
} from '../../miniatureAssets/__tests__/modelFiles.test-support';
import { decodeMiniature } from '../../miniatureAssets/decode';
import { assetIdentity, assetPath } from '../../miniatureAssets/pack';
import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../mechKitParts';
import {
  MechPosture,
  placeOnGround,
  transformMeshVectors,
  type IGroundModel,
  type IMechPose,
  type V3,
} from '../mechMeshGround';
import { roundedSurfaces } from '../miniatureRendering/roundedSurface';

const box = (
  id: string,
  group: MechPartGroup,
  center: [number, number, number],
  size: [number, number, number],
  material = MechPartMaterial.Armor,
): IMechPart => ({ id, group, center, size, material, bevel: 0.4 });

const { Lower, Upper } = MechPartGroup;
/** Model space: x lateral, y forward, z up. The barrel reaches 26 forward. */
const RIFLEMAN: readonly IMechPart[] = [
  box('foot-l', Lower, [-4, 1, 1], [4, 8, 2]),
  box('foot-r', Lower, [4, 1, 1], [4, 8, 2]),
  box('leg-l', Lower, [-4, 0, 10], [3, 3, 16]),
  box('leg-r', Lower, [4, 0, 10], [3, 3, 16]),
  box('hips', Lower, [0, 0, 19], [12, 6, 4]),
  box('torso', Upper, [0, 0, 27], [14, 8, 12]),
  box('head', Upper, [0, 1, 35], [5, 5, 4]),
  box('arm-r', Upper, [9, 2, 25], [3, 4, 10]),
  box('barrel', Upper, [9, 14, 22], [2, 24, 2], MechPartMaterial.Weapon),
];

/** Most the body's up axis may rise off the ground and still read as lying. */
const LYING_TILT_DEG = 45;

const PRONE: IMechPose = {
  headingSteps: 0,
  twistSteps: 0,
  posture: MechPosture.Prone,
};

interface IPlaced {
  readonly group: MechPartGroup;
  readonly points: Float64Array | Float32Array | readonly number[];
  readonly triangles: ReadonlyArray<readonly [number, number, number]>;
}

/** Every placed vertex, as the painter and Orbit receive it. */
function placed(model: IGroundModel): IPlaced[] {
  return model.parts.map(({ part, centre, verts, faces }) => {
    if (part.skin) {
      const points = transformMeshVectors(
        part.skin.positions,
        model.axesOf(part),
        centre,
        part.size,
      );
      const triangles: Array<[number, number, number]> = [];
      const ix = part.skin.indices;
      for (let i = 0; i < ix.length; i += 3)
        triangles.push([ix[i]!, ix[i + 1]!, ix[i + 2]!]);
      return { group: part.group, points, triangles };
    }
    const points = verts.flatMap((v) => [...v]);
    const index = new Map(verts.map((v, i) => [v, i]));
    const triangles: Array<[number, number, number]> = [];
    for (const { pts } of faces)
      for (let k = 1; k + 1 < pts.length; k++)
        triangles.push([
          index.get(pts[0]!)!,
          index.get(pts[k]!)!,
          index.get(pts[k + 1]!)!,
        ]);
    return { group: part.group, points, triangles };
  });
}

const at = (p: IPlaced['points'], i: number): V3 => [
  p[3 * i]!,
  p[3 * i + 1]!,
  p[3 * i + 2]!,
];

/** Shell centre of mass: triangle centroids weighted by area. */
function centreOfMass(parts: readonly IPlaced[]): V3 {
  let w = 0;
  const c: V3 = [0, 0, 0];
  for (const { points, triangles } of parts)
    for (const [i, j, k] of triangles) {
      const a = at(points, i),
        b = at(points, j),
        d = at(points, k);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      const area = Math.hypot(
        u[1]! * v[2]! - u[2]! * v[1]!,
        u[2]! * v[0]! - u[0]! * v[2]!,
        u[0]! * v[1]! - u[1]! * v[0]!,
      );
      w += area;
      for (let n = 0; n < 3; n++) c[n] += (area * (a[n]! + b[n]! + d[n]!)) / 3;
    }
  return [c[0] / w, c[1] / w, c[2] / w];
}

interface IRest {
  readonly lowest: number;
  readonly lowerClearance: number;
  readonly height: number;
  readonly com: V3;
  /** Ground (x, y) of every vertex within the contact tolerance. */
  readonly contact: ReadonlyArray<readonly [number, number]>;
}

/** Signed distance of q inside the convex hull of the points (negative outside). */
function insideSupport(
  points: ReadonlyArray<readonly [number, number]>,
  q: readonly [number, number],
): number {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (
    o: readonly [number, number],
    a: readonly [number, number],
    b: readonly [number, number],
  ) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const chain = (order: typeof sorted) => {
    const out: Array<readonly [number, number]> = [];
    for (const p of order) {
      while (
        out.length >= 2 &&
        turn(out[out.length - 2]!, out[out.length - 1]!, p) <= 0
      )
        out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  const hull = [...chain(sorted), ...chain([...sorted].reverse())];
  if (hull.length < 3) return -Infinity;
  let d = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]!,
      b = hull[(i + 1) % hull.length]!;
    const ex = b[0] - a[0],
      ey = b[1] - a[1];
    d = Math.min(
      d,
      (ex * (q[1] - a[1]) - ey * (q[0] - a[0])) / Math.hypot(ex, ey),
    );
  }
  return d;
}

function measure(model: IGroundModel, touch: number): IRest {
  const parts = placed(model);
  let lowest = Infinity,
    lowerClearance = Infinity,
    height = -Infinity;
  const contact: Array<readonly [number, number]> = [];
  for (const { group, points } of parts)
    for (let i = 0; i < points.length / 3; i++) {
      const [x, y, z] = at(points, i);
      lowest = Math.min(lowest, z);
      height = Math.max(height, z);
      if (group === MechPartGroup.Lower)
        lowerClearance = Math.min(lowerClearance, z);
      if (z <= touch) contact.push([x, y]);
    }
  return { lowest, lowerClearance, height, com: centreOfMass(parts), contact };
}

function expectResting(model: IGroundModel, legs: number): IRest {
  const rest = measure(model, 1e-3);
  // Nothing below the ground, and something touches it.
  expect(rest.lowest).toBeGreaterThanOrEqual(-1e-4);
  expect(rest.lowest).toBeLessThan(1e-4);
  // The legs reach the ground: the figure is not balanced on its muzzle.
  expect(rest.lowerClearance).toBeLessThan(legs);
  // The centre of mass stands over the polygon of ground contacts, so the
  // figure would tip neither forward nor sideways.
  expect(
    insideSupport(rest.contact, [rest.com[0], rest.com[1]]),
  ).toBeGreaterThanOrEqual(-1e-6);
  // The painted rounded surfaces do not sink either.
  for (const s of roundedSurfaces(model, false))
    for (let i = 2; i < s.positions.length; i += 3)
      expect(s.positions[i]!).toBeGreaterThanOrEqual(-1e-3);
  return rest;
}

describe('prone rest', () => {
  it('lays a long-barrelled figure on a stable base with its legs down', () => {
    const rest = expectResting(
      placeOnGround(RIFLEMAN, PRONE, projectTabletopVertex),
      1e-3,
    );
    // Lying, not standing: the body's up axis lies within the lying band of
    // the ground plane, the head still leads, and it is lower than the
    // 37-unit standing figure.
    const model = placeOnGround(RIFLEMAN, PRONE, projectTabletopVertex);
    const [, ahead, up] = model.axesOf(RIFLEMAN[5]!);
    const band = Math.sin((LYING_TILT_DEG * Math.PI) / 180);
    expect(Math.abs(up[2])).toBeLessThanOrEqual(band + 1e-9);
    expect(ahead[2]).toBeLessThan(0);
    expect(rest.height).toBeLessThan(37);
  });

  it('rests the same way whatever the heading or torso twist', () => {
    const reference = measure(
      placeOnGround(RIFLEMAN, PRONE, projectTabletopVertex),
      1e-3,
    );
    for (const headingSteps of [1, 3, 5])
      for (const twistSteps of [-1, 0, 1]) {
        const rest = measure(
          placeOnGround(
            RIFLEMAN,
            { ...PRONE, headingSteps, twistSteps },
            projectTabletopVertex,
          ),
          1e-3,
        );
        expect(rest.lowest).toBeCloseTo(0, 6);
        expect(rest.height).toBeCloseTo(reference.height, 6);
        expect(rest.lowerClearance).toBeCloseTo(reference.lowerClearance, 6);
      }
  });

  it('is deterministic for repeated placement', () => {
    const a = placeOnGround(RIFLEMAN, PRONE, projectTabletopVertex);
    const b = placeOnGround([...RIFLEMAN], PRONE, projectTabletopVertex);
    expect(b.parts.map((p) => p.verts)).toEqual(a.parts.map((p) => p.verts));
    expect(b.parts.map((p) => p.centre)).toEqual(a.parts.map((p) => p.centre));
  });

  itWithModels(
    'rests the installed Forearm PPC Panther trial on its legs',
    () => {
      const manifest = JSON.parse(
        readFileSync('public/miniature-mounts/manifest.json', 'utf8'),
      ) as { models: Array<Parameters<typeof assetPath>[0]> };
      const asset = manifest.models.find(
        (m) => m.id === 'trial-panther-new-kit',
      )!;
      const bytes = readFileSync('public' + assetPath(asset, 'board'));
      const parts = boardScale(
        decodeMiniature(
          new Uint8Array(bytes).buffer,
          assetIdentity(asset, 'board'),
        ),
        35,
      );
      const model = placeOnGround(parts, PRONE, projectTabletopVertex);
      const standing = measure(
        placeOnGround(
          parts,
          { ...PRONE, posture: MechPosture.Standing },
          projectTabletopVertex,
        ),
        1e-3,
      );
      // Within 2% of the standing height of the ground.
      expectResting(model, 0.02 * standing.height);
    },
  );
});

/** Installed board model by id, from the gallery or the mount trials. */
function installedBoard(id: string): readonly IMechPart[] {
  type Asset = Parameters<typeof assetPath>[0];
  const gallery = JSON.parse(
    readFileSync('public/miniatures/manifest.json', 'utf8'),
  ) as { bodies: Array<{ tonnage: number; models: Asset[] }> };
  for (const body of gallery.bodies) {
    const asset = body.models.find((m) => m.id === id);
    if (!asset) continue;
    const bytes = readFileSync('public' + assetPath(asset, 'board'));
    return boardScale(
      decodeMiniature(
        new Uint8Array(bytes).buffer,
        assetIdentity(asset, 'board'),
      ),
      body.tonnage,
    );
  }
  throw new Error(`no installed model ${id}`);
}

enum RestKind {
  FaceDown = 'face down',
  FaceUp = 'face up',
  Side = 'side',
}

/**
 * Pose of a placed prone model: which way it lies (read from the axes of an
 * untilted leg part, which carries no twist), how far its up axis rises off
 * the ground, and how far its head end (centre of mass to eyes) turns from
 * the unit's facing, measured on the ground.
 */
function readPose(parts: readonly IMechPart[], pose: IMechPose) {
  const leg =
    parts.find((p) => p.group === Lower && !p.pitch && !p.roll && !p.yaw) ??
    parts[0]!;
  const model = placeOnGround(parts, pose, projectTabletopVertex);
  const [side, ahead, up] = model.axesOf(leg);
  // The model direction that points at the ground.
  const down = [-side[2], -ahead[2], -up[2]] as const;
  const heading = (Math.atan2(down[0], down[1]) * 180) / Math.PI;
  const kind =
    Math.abs(heading) <= 45
      ? RestKind.FaceDown
      : Math.abs(heading) >= 135
        ? RestKind.FaceUp
        : RestKind.Side;
  // Ground coordinates divide y by the projector's depth scale; undo it.
  const depth = projectTabletopVertex(0, 1, 0, 0).y;
  const flat = (v: readonly number[]) => [v[0]!, v[1]! * depth] as const;
  const com = measure(model, 1e-3).com;
  const eyes = placed(model).filter(
    (_, i) => model.parts[i]!.part.material === MechPartMaterial.Eye,
  );
  const eye: V3 = [0, 0, 0];
  let n = 0;
  for (const { points } of eyes)
    for (let i = 0; i < points.length; i += 3, n++)
      for (let k = 0; k < 3; k++) eye[k] += points[i + k]!;
  const head = flat([eye[0] / n - com[0], eye[1] / n - com[1]]);
  // Facing on the ground: where the model's forward axis points standing.
  const [, forward] = placeOnGround(
    parts,
    { ...pose, posture: MechPosture.Standing },
    projectTabletopVertex,
  ).axesOf(leg);
  const facing = flat(forward);
  const turn = Math.atan2(
    head[0] * facing[1] - head[1] * facing[0],
    head[0] * facing[0] + head[1] * facing[1],
  );
  return {
    kind,
    upTiltDeg: (Math.asin(Math.min(1, Math.abs(up[2]))) * 180) / Math.PI,
    turnDeg: (Math.abs(turn) * 180) / Math.PI,
  };
}

describeWithModels('prone rest of installed models', () => {
  // Expected kinds follow the preference face down with legs, face down,
  // face up, side, among rests no taller than the standing figure. Evidence:
  // .review/mount-rollout-20261218/prone2/explore-board.json. Omega and the
  // Scorpion quad stand lower than any stable lying rest, so they take their
  // lowest one, on the side. The Blitzkrieg has no face-down rest that
  // reaches its legs.
  it.each([
    ['blitzkrieg-btz-3f', RestKind.FaceDown, true, false],
    ['falconer-flc-8r', RestKind.FaceUp, true, true],
    ['celerity-clr-03-o', RestKind.Side, true, true],
    ['omega-standard', RestKind.Side, false, true],
    ['scorpion-scp-1n', RestKind.Side, false, true],
  ])('lays %s %s, stable and facing its heading', (id, kind, low, legs) => {
    const parts = installedBoard(id);
    const standing = measure(
      placeOnGround(
        parts,
        { ...PRONE, posture: MechPosture.Standing },
        projectTabletopVertex,
      ),
      1e-3,
    );
    for (const headingSteps of [0, 2, 5]) {
      const pose = { ...PRONE, headingSteps };
      const rest = expectResting(
        placeOnGround(parts, pose, projectTabletopVertex),
        legs ? 0.02 * standing.height : Infinity,
      );
      if (low) expect(rest.height).toBeLessThan(standing.height);
      const read = readPose(parts, pose);
      expect(read.kind).toBe(kind);
      expect(read.upTiltDeg).toBeLessThanOrEqual(LYING_TILT_DEG + 1e-6);
      // The head end points along the unit's facing within 1°.
      expect(read.turnDeg).toBeLessThanOrEqual(1);
    }
  });
});
