/**
 * The prone rest rule: exact convex hull, the faces that hold the centre of
 * mass, the preference among them, and the frame that lays one down.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 */
import {
  applyFrame,
  chooseRest,
  convexHull,
  ProneRestKind,
  restCandidates,
  proneRest,
  restFrame,
  restKind,
  type IRestCandidate,
  type RestVector,
} from '../proneRest';

/** Every (x, y, z) of a prism: the (y, z) outline extruded over x ∈ [−2, 2]. */
function prism(outline: ReadonlyArray<readonly [number, number]>): number[] {
  return [-2, 2].flatMap((x) => outline.flatMap(([y, z]) => [x, y, z]));
}

/** Leg flags: vertices below `z`. */
const legsBelow = (points: readonly number[], z: number) =>
  Array.from({ length: points.length / 3 }, (_, i) =>
    points[3 * i + 2]! < z ? 1 : 0,
  );

const dot = (a: RestVector, b: RestVector) =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

describe('convexHull', () => {
  it('is closed and holds every point, ignoring interior and repeated points', () => {
    const cube = [0, 1].flatMap((x) =>
      [0, 1].flatMap((y) => [0, 1].flatMap((z) => [x * 4, y * 4, z * 4])),
    );
    const points = [...cube, 2, 2, 2, 1, 3, 2, ...cube.slice(0, 6)];
    const hull = convexHull(points)!;
    expect(hull.triangles).toHaveLength(12);
    const edges = new Set(
      hull.triangles.flatMap((t) =>
        [0, 1, 2].map((e) => `${t.v[e]},${t.v[(e + 1) % 3]}`),
      ),
    );
    for (const e of edges)
      expect(edges.has(e.split(',').reverse().join(','))).toBe(true);
    const g = hull.grid;
    for (const t of hull.triangles) {
      const a = t.v[0];
      const offset =
        t.normal[0] * g[3 * a]! +
        t.normal[1] * g[3 * a + 1]! +
        t.normal[2] * g[3 * a + 2]!;
      for (let i = 0; i < g.length; i += 3)
        expect(
          t.normal[0] * g[i]! +
            t.normal[1] * g[i + 1]! +
            t.normal[2] * g[i + 2]!,
        ).toBeLessThanOrEqual(offset);
    }
  });

  it('has no hull for flat input', () => {
    expect(convexHull([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0])).toBeUndefined();
  });
});

describe('restKind', () => {
  it('names the side that meets the ground and refuses upright attitudes', () => {
    expect(restKind([0, 1, 0], true)).toBe(ProneRestKind.FaceDownLegs);
    expect(restKind([0, 1, 0], false)).toBe(ProneRestKind.FaceDown);
    expect(restKind([0, -1, 0], true)).toBe(ProneRestKind.FaceUp);
    expect(restKind([1, 0, 0], true)).toBe(ProneRestKind.Side);
    expect(restKind([0, 0, -1], true)).toBeUndefined(); // standing
    expect(restKind([0, 0, 1], true)).toBeUndefined(); // on its head
    const steep = Math.sin((50 * Math.PI) / 180);
    expect(
      restKind([0, Math.cos((50 * Math.PI) / 180), -steep], true),
    ).toBeUndefined();
  });
});

describe('chooseRest', () => {
  const c = (
    kind: ProneRestKind | undefined,
    score: number,
    heightShare = 0.5,
  ): IRestCandidate => ({
    down: [0, 1, 0],
    kind,
    margin: 1,
    legClearance: 0,
    heightShare,
    score,
  });

  it('prefers face down with legs, then face down, then face up, then side', () => {
    const side = c(ProneRestKind.Side, 1);
    const up = c(ProneRestKind.FaceUp, 0.99);
    const down = c(ProneRestKind.FaceDown, 0.9);
    const legs = c(ProneRestKind.FaceDownLegs, 0.8);
    expect(chooseRest([side, up, down, legs])).toBe(legs);
    expect(chooseRest([side, up, down])).toBe(down);
    expect(chooseRest([side, up])).toBe(up);
    expect(chooseRest([side, c(undefined, 1)])).toBe(side);
    expect(chooseRest([c(undefined, 1)])).toBeUndefined();
  });

  it('takes the plainest fall within a kind', () => {
    const near = c(ProneRestKind.FaceDown, 0.99);
    expect(chooseRest([c(ProneRestKind.FaceDown, 0.7), near])).toBe(near);
  });

  it('passes over rests taller than the standing figure, else takes the lowest', () => {
    const nose = c(ProneRestKind.FaceDownLegs, 1, 1.8);
    const flank = c(ProneRestKind.Side, 0.9, 0.95);
    expect(chooseRest([nose, flank])).toBe(flank);
    const back = c(ProneRestKind.FaceUp, 1, 1.4);
    const tall = c(ProneRestKind.Side, 1, 1.2);
    expect(chooseRest([nose, back, tall])).toBe(tall);
  });
});

describe('restCandidates', () => {
  it('lays a tall block face down on its legs', () => {
    const block = prism([
      [0, 0],
      [2, 0],
      [2, 10],
      [0, 10],
    ]);
    const pick = chooseRest(
      restCandidates(block, legsBelow(block, 3), [0, 1, 5]),
    )!;
    expect(pick.kind).toBe(ProneRestKind.FaceDownLegs);
    expect(pick.down[1]).toBeCloseTo(1, 9);
  });

  it('skips the nearest face down when it does not hold the centre of mass', () => {
    // Outline in (forward, up): a shin face from (2, 0) to (3, 4) and a
    // chest face from (3, 4) to (2, 10). The centre's projection falls past
    // the shin face's top, so only the chest face holds it.
    const figure = prism([
      [0, 0],
      [2, 0],
      [3, 4],
      [2, 10],
      [0, 10],
    ]);
    const centre: RestVector = [0, 1.3, 5];
    const candidates = restCandidates(figure, legsBelow(figure, 3), centre);
    for (const k of candidates) expect(k.margin).toBeGreaterThan(0);
    const pick = chooseRest(candidates)!;
    expect(pick.kind).toBe(ProneRestKind.FaceDown);
    // The chest face: its down direction leans up the body.
    expect(pick.down[2]).toBeGreaterThan(0);
    expect(dot(pick.down, [0, 6, 1])).toBeCloseTo(Math.hypot(6, 1), 9);
  });
});

describe('restFrame', () => {
  it('turns the down direction to the ground and the head to the facing', () => {
    const n = Math.hypot(0.3, 0.9, -0.2);
    const down: RestVector = [0.3 / n, 0.9 / n, -0.2 / n];
    const f = restFrame(down);
    const lowered = applyFrame(f, down);
    expect(lowered[0]).toBeCloseTo(0, 12);
    expect(lowered[1]).toBeCloseTo(0, 12);
    expect(lowered[2]).toBeCloseTo(-1, 12);
    // Up axis horizontal part points along +y.
    expect(f.z[0]).toBeCloseTo(0, 12);
    expect(f.z[1]).toBeGreaterThan(0);
    // A rotation: orthonormal, right-handed.
    for (const [a, b] of [
      [f.x, f.y],
      [f.y, f.z],
      [f.z, f.x],
    ] as const)
      expect(dot(a, b)).toBeCloseTo(0, 12);
    const cx: RestVector = [
      f.x[1] * f.y[2] - f.x[2] * f.y[1],
      f.x[2] * f.y[0] - f.x[0] * f.y[2],
      f.x[0] * f.y[1] - f.x[1] * f.y[0],
    ];
    expect(dot(cx, f.z)).toBeCloseTo(1, 12);
  });
});

describe('proneRest', () => {
  it('turns the head end, centre of mass to eyes, along the facing', () => {
    // A long, low block (a quad): its eyes at the front, its centre in the
    // middle. However it lies, the eyes lead along rest-space +y.
    const body = [-3, 3].flatMap((x) =>
      [0, 20].flatMap((y) => [0, 6].flatMap((z) => [x, y, z])),
    );
    const centre: RestVector = [0, 10, 3];
    const eyes: RestVector = [0, 20, 4];
    const rest = proneRest(body, legsBelow(body, 1), centre, eyes)!;
    const lead = applyFrame(rest.frame, [
      eyes[0] - centre[0],
      eyes[1] - centre[1],
      eyes[2] - centre[2],
    ]);
    expect(Math.abs(Math.atan2(lead[0], lead[1]))).toBeLessThan(1e-9);
    // Standing on its feet is not lying: it falls onto a flank.
    expect(rest.rest.kind).toBe(ProneRestKind.Side);
  });
});
