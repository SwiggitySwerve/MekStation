/**
 * Guided battle 452 (argus-draft.png): the Atlas plate sat on Argus's drafted
 * shaft where it crosses the friendly hex. Name plates must treat the drawn
 * per-hex route as a keep-out at every camera turn, through doglegs, without
 * reserving the anchor chord or the friendly's whole hex.
 *
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/tactical-movement-intent-composer/specs/tactical-map-interface/spec.md
 */
import type {
  IHexCoordinate,
  ILocomotionLeg,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import type { IOverlayPoint } from '../../HexMapDisplay/Overlays.tabletopAnchor';
import type { ILabelRect } from '../../tabletop/labelTypes';

import { createTabletopProjection } from '../../HexMapDisplay/tabletopProjection';
import { waypointKeepouts } from '../waypointBadge';

const STEPS: readonly MapIsometricRotationStep[] = [0, 1, 2, 3, 4, 5];
const SCALES = [1, 0.6];
const run = { mode: MovementType.Run, mp: 5 };

const hex = (q: number, r: number): IHexCoordinate => ({ q, r });

// Argus at (0,1) drafts straight north through Atlas at (0,0) to (0,-2).
const throughFriendly: ILocomotionLeg[] = [
  {
    from: { hex: hex(0, 1), facingChange: 0 },
    to: { hex: hex(0, -2), facingChange: 0 },
    path: [hex(0, 0), hex(0, -1), hex(0, -2)],
    mpCost: 3,
  },
];
const friendly = hex(0, 0);

// Two ground legs whose per-hex routes bend away from their anchor chords.
const dogleg: ILocomotionLeg[] = [
  {
    from: { hex: hex(0, 0), facingChange: 0 },
    to: { hex: hex(2, 0), facingChange: 1 },
    path: [hex(1, -1), hex(2, -1), hex(3, -1), hex(2, 0)],
    mpCost: 5,
  },
  {
    from: { hex: hex(2, 0), facingChange: 0 },
    to: { hex: hex(2, -3), facingChange: 2 },
    path: [hex(3, -1), hex(3, -2), hex(2, -2), hex(2, -3)],
    mpCost: 6,
  },
];

const routeHexes = (legs: readonly ILocomotionLeg[]) =>
  legs.flatMap((l) => [l.from.hex, ...l.path]);

function setup(
  legs: readonly ILocomotionLeg[],
  step: MapIsometricRotationStep,
) {
  const hexes = [
    ...routeHexes(legs),
    hex(-1, 0),
    hex(1, 0),
    hex(-1, 1),
    hex(1, -1),
  ];
  const projection = createTabletopProjection(hexes, new Map(), step);
  // The drawn shaft: anchor, then every routed hex, per leg.
  const segments = legs.flatMap((l) => {
    const pts = [l.from.hex, ...l.path].map((h) => projection.screen(h));
    return pts.slice(1).map((b, i) => [pts[i], b] as const);
  });
  const spacing = Math.hypot(
    projection.screen(hex(0, 1)).x - projection.screen(hex(0, 0)).x,
    projection.screen(hex(0, 1)).y - projection.screen(hex(0, 0)).y,
  );
  return { projection, segments, spacing };
}

const covered = (p: IOverlayPoint, boxes: readonly ILabelRect[], s: number) =>
  boxes.some(
    (b) =>
      p.x * s >= b.x &&
      p.x * s <= b.x + b.width &&
      p.y * s >= b.y &&
      p.y * s <= b.y + b.height,
  );

const lerp = (a: IOverlayPoint, b: IOverlayPoint, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

function distanceToSegment(
  p: IOverlayPoint,
  a: IOverlayPoint,
  b: IOverlayPoint,
) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len
    ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len))
    : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

describe('waypoint keepouts follow the drafted per-hex shaft', () => {
  describe.each(STEPS)('rotation step %i', (step) => {
    describe.each(SCALES)('scale %f', (scale) => {
      it.each([
        ['straight through a friendly', throughFriendly],
        ['dogleg', dogleg],
      ] as const)('reserves every point of the %s shaft', (_name, legs) => {
        const { projection, segments } = setup(legs, step);
        // Zoom below the chip threshold so only route geometry reserves space.
        const boxes = waypointKeepouts(
          { legs, zoom: 0.5, routeTotal: run },
          projection,
          scale,
        )!;
        const exposed = segments.flatMap(([a, b], i) =>
          [0.25, 0.5, 0.75]
            .map((t) => lerp(a, b, t))
            .filter((p) => !covered(p, boxes, scale))
            .map(
              (p) => `segment ${i} @ (${p.x.toFixed(1)}, ${p.y.toFixed(1)})`,
            ),
        );
        expect(exposed).toEqual([]);
      });

      it('leaves the friendly hex beside the shaft free for its plate', () => {
        const { projection, segments, spacing } = setup(throughFriendly, step);
        const boxes = waypointKeepouts(
          { legs: throughFriendly, zoom: 1, routeTotal: run },
          projection,
          scale,
        )!;
        const centre = projection.screen(friendly);
        const [a, b] = segments[0];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const normal = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
        for (const side of [-1, 1]) {
          const beside = {
            x: centre.x + side * normal.x * spacing * 0.45,
            y: centre.y + side * normal.y * spacing * 0.45,
          };
          expect(covered(beside, boxes, scale)).toBe(false);
        }
      });

      it('does not reserve the dogleg anchor chords off the drawn route', () => {
        const { projection, segments, spacing } = setup(dogleg, step);
        const boxes = waypointKeepouts(
          { legs: dogleg, zoom: 0.5, routeTotal: run },
          projection,
          scale,
        )!;
        const offRoute = dogleg.flatMap((l) => {
          const a = projection.screen(l.from.hex);
          const b = projection.screen(l.to.hex);
          return [0.2, 0.35, 0.5, 0.65, 0.8]
            .map((t) => lerp(a, b, t))
            .filter((p) =>
              segments.every(
                ([s, e]) => distanceToSegment(p, s, e) > spacing * 0.45,
              ),
            );
        });
        // The bends must leave chord points clear of the route to test.
        expect(offRoute.length).toBeGreaterThan(0);
        expect(offRoute.filter((p) => covered(p, boxes, scale))).toEqual([]);
      });
    });
  });
});
