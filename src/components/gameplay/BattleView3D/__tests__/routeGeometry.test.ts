import type { IHexCoordinate } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import {
  type IMovementTrace,
  movementTraceGait,
} from '../../turnSequence/movementTraceModel';
import { buildBoard3D, hexToWorld, type IBoard3D } from '../battleView3d.model';
import {
  buildRouteGeometry,
  ROUTE_LIFT,
  routeSignature,
} from '../routeGeometry';

const path = [
  { q: 0, r: 0 },
  { q: 1, r: 0 },
  { q: 2, r: 0 },
];
const board = buildBoard3D(4, []);
const trace = (extra: Partial<IMovementTrace>): IMovementTrace => ({
  id: 'u',
  friendly: true,
  path,
  jumping: false,
  ...extra,
});

const heights = (vertices: readonly number[]) =>
  vertices.filter((_, n) => n % 3 === 1);

const raise = (from: IBoard3D, key: string, topY: number): IBoard3D => {
  const hex = from.byKey.get(key)!;
  return { ...from, byKey: new Map(from.byKey).set(key, { ...hex, topY }) };
};

describe('buildRouteGeometry', () => {
  it('reads the gait from the shared movementTraceGait owner', () => {
    const cases: Partial<IMovementTrace>[] = [
      {},
      { draft: true },
      { mode: MovementType.Walk },
      { mode: MovementType.Run },
      { mode: MovementType.Sprint },
      { mode: MovementType.Evade },
      { mode: MovementType.Jump },
      { jumping: true },
      { jumping: true, mode: MovementType.Walk },
    ];
    for (const extra of cases) {
      const t = trace(extra);
      expect(buildRouteGeometry(board, t).mode).toBe(movementTraceGait(t));
    }
  });

  it('heads a walk with one chevron, a run with two and an undecided route with a plain arrowhead', () => {
    const solid = (extra: Partial<IMovementTrace>) =>
      buildRouteGeometry(board, trace({ draft: true, ...extra })).solid;
    const undecided = solid({});
    const walk = solid({ mode: MovementType.Walk });
    const run = solid({ mode: MovementType.Run });
    // Same start ring; the shaft flows. A chevron is two quads (12
    // vertices); the undecided arrowhead is one triangle (3 vertices).
    expect((walk.length - undecided.length) / 3).toBe(12 - 3);
    expect((run.length - walk.length) / 3).toBe(12);
    // A pending undecided route never draws the same shape as a pending walk.
    expect(undecided).not.toEqual(walk);
    for (const s of [undecided, walk, run]) expect(s.length % 9).toBe(0);
  });

  it('flies a jump above the ground it crosses and lands on the hex top', () => {
    const jump = buildRouteGeometry(board, trace({ mode: MovementType.Jump }));
    const walk = buildRouteGeometry(board, trace({ mode: MovementType.Walk }));
    expect(jump.mode).toBe('jump');
    expect(Math.max(...heights(jump.solid))).toBeGreaterThan(0.5);
    expect(Math.max(...heights(walk.solid))).toBeCloseTo(ROUTE_LIFT, 5);
    expect(Math.min(...heights(jump.solid))).toBeGreaterThan(0);
    // Over a raised middle hex the arc clears its top all the way across.
    const hill = raise(board, '1,0', 2);
    const over = buildRouteGeometry(hill, trace({ mode: MovementType.Jump }));
    const mid = hexToWorld({ q: 1, r: 0 });
    for (let i = 0; i < over.solid.length; i += 3) {
      const d = Math.hypot(over.solid[i] - mid.x, over.solid[i + 2] - mid.z);
      if (d < 0.8) expect(over.solid[i + 1]).toBeGreaterThan(2 + ROUTE_LIFT);
    }
  });

  it('animates only a pending route and marks a committed endpoint', () => {
    const pending = buildRouteGeometry(board, trace({ draft: true }));
    const committed = buildRouteGeometry(
      board,
      trace({ mode: MovementType.Walk }),
    );
    expect(pending.pending).toBe(true);
    expect(pending.flow.length).toBeGreaterThan(0);
    expect(pending.flowAlong).toHaveLength(pending.flow.length / 3);
    // Distance along the route grows toward the destination.
    expect(pending.flowAlong[pending.flowAlong.length - 1]).toBeGreaterThan(
      pending.flowAlong[0],
    );
    expect(committed.pending).toBe(false);
    expect(committed.flow).toEqual([]);
    // The committed endpoint mark is a hex ring of six quads at the target.
    const end = board.byKey.get('2,0')!;
    const nearRim = (vertices: readonly number[]) => {
      let count = 0;
      for (let i = 0; i < vertices.length; i += 3) {
        const d = Math.hypot(
          vertices[i] - end.world.x,
          vertices[i + 2] - end.world.z,
        );
        if (d > 0.6 && d < 0.8) count += 1;
      }
      return count;
    };
    expect(nearRim(committed.solid)).toBeGreaterThanOrEqual(36);
    expect(nearRim(pending.solid)).toBe(0);
  });

  it.each([
    [
      'east, up then down',
      [
        { q: -1, r: 0 },
        { q: 0, r: 0 },
        { q: 1, r: 0 },
      ],
    ],
    [
      'south, up then down',
      [
        { q: 0, r: -1 },
        { q: 0, r: 0 },
        { q: 0, r: 1 },
      ],
    ],
    [
      'west, up then down',
      [
        { q: 1, r: -1 },
        { q: 0, r: 0 },
        { q: -1, r: 1 },
      ],
    ],
  ] as const)(
    'climbs a raised hex (%s) with risers on the low side, off the cliff face',
    (_, route: readonly IHexCoordinate[]) => {
      const hill = raise(board, '0,0', 1.5);
      const solid = buildRouteGeometry(
        hill,
        trace({ path: route, mode: MovementType.Walk }),
      ).solid;
      expect(Math.max(...heights(solid))).toBeCloseTo(1.5 + ROUTE_LIFT, 5);
      const centre = hexToWorld({ q: 0, r: 0 });
      for (const outer of [route[0], route[2]]) {
        const o = hexToWorld(outer);
        const len = Math.hypot(o.x - centre.x, o.z - centre.z);
        let riser = 0;
        for (let i = 0; i < solid.length; i += 3) {
          // Signed distance past the cliff face toward the low hex.
          const d =
            ((solid[i] - centre.x) * (o.x - centre.x) +
              (solid[i + 2] - centre.z) * (o.z - centre.z)) /
              len -
            Math.sqrt(3) / 2;
          // Nothing lies in the prism's side face, where it would z-fight.
          expect(Math.abs(d)).toBeGreaterThan(0.01);
          if (d > 0 && d < 0.2 && solid[i + 1] > 1) riser += 1;
        }
        // The riser's top edge overhangs the low side.
        expect(riser).toBeGreaterThan(0);
      }
    },
  );

  it('breaks the shaft where a unit walks backwards, and holds the route still', () => {
    const walk = { mode: MovementType.Walk, draft: true };
    const back = buildRouteGeometry(
      board,
      trace({ ...walk, backwardLegs: [1] }),
    );
    expect(back.flow).toEqual([]);
    /** How much of a leg the shaft covers, a few steps across its middle. */
    const covered = (solid: readonly number[], leg: number) => {
      const [a, b] = [path[leg - 1], path[leg]].map(hexToWorld);
      const along: number[][] = [];
      for (let i = 0; i < solid.length; i += 9)
        along.push(
          [0, 3, 6].map(
            (n) =>
              ((solid[i + n] - a.x) * (b.x - a.x) +
                (solid[i + n + 2] - a.z) * (b.z - a.z)) /
              3,
          ),
        );
      const samples = Array.from({ length: 60 }, (_, n) => 0.25 + n * 0.005);
      return (
        samples.filter((at) =>
          along.some((t) => Math.min(...t) <= at && Math.max(...t) >= at),
        ).length / samples.length
      );
    };
    expect(covered(back.solid, 1)).toBeLessThan(0.8);
    expect(covered(back.solid, 1)).toBeGreaterThan(0.3);
    expect(covered(back.solid, 2)).toBe(1);
  });

  it('draws nothing for an off-board or stationary path', () => {
    expect(buildRouteGeometry(board, trace({ path: [path[0]] })).solid).toEqual(
      [],
    );
    expect(
      buildRouteGeometry(board, trace({ path: [path[0], { q: 40, r: 0 }] }))
        .solid,
    ).toEqual([]);
  });
});

describe('routeSignature', () => {
  it('stays equal for a rebuilt but unchanged trace list, and changes with anything drawn', () => {
    const base = [trace({ draft: true, mode: MovementType.Walk })];
    const same = [
      trace({
        draft: true,
        mode: MovementType.Walk,
        path: path.map((hex) => ({ ...hex })),
      }),
    ];
    expect(routeSignature(same)).toBe(routeSignature(base));
    const changed: Partial<IMovementTrace>[] = [
      { draft: false, mode: MovementType.Walk },
      { draft: true, mode: MovementType.Run },
      { draft: true },
      { draft: true, mode: MovementType.Walk, friendly: false },
      { draft: true, mode: MovementType.Walk, jumping: true },
      { draft: true, mode: MovementType.Walk, path: path.slice(0, 2) },
      { draft: true, mode: MovementType.Walk, id: 'other' },
      { draft: true, mode: MovementType.Walk, backwardLegs: [1] },
      { draft: true, mode: MovementType.Walk, backwardLegs: [2] },
    ];
    const signatures = new Set([
      routeSignature(base),
      ...changed.map((extra) => routeSignature([trace(extra)])),
    ]);
    expect(signatures.size).toBe(changed.length + 1);
    expect(routeSignature([])).toBe('');
  });
});
