/**
 * Browser-side pick and heading probes for the Tabletop board.
 *
 * Everything here reads the rendered DOM: screen geometry comes from each
 * element's own `getScreenCTM()` (the browser's composed transform) and
 * owners come from `document.elementFromPoint` or real click targets. None of
 * the app's projection helpers are re-implemented, so a projection bug shows
 * up as a mismatch instead of being copied into the expectation.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { expect, type Page } from '@playwright/test';

export interface IAxial {
  readonly q: number;
  readonly r: number;
}

export interface IScreenPoint {
  readonly x: number;
  readonly y: number;
}

export interface IPickSample extends IScreenPoint {
  /** `hex-q-r` or `unit-token-<id>` that owns the topmost hit, else null. */
  readonly owner: string | null;
  /** Other board hexes whose projected top polygon also contains the point. */
  readonly underHexes?: readonly string[];
}

export interface ITabletopProbeRequest {
  readonly raisedHex: IAxial;
  readonly wallHex: IAxial;
  readonly units: readonly { readonly unitId: string; readonly hex: IAxial }[];
  readonly fogged: readonly { readonly unitId: string }[];
}

export interface IUnitProbe {
  readonly unitId: string;
  readonly bodySamples: readonly IPickSample[];
  /** Screen vector from the arrow base midpoint to its tip, or null. */
  readonly arrow: IScreenPoint | null;
  /** Screen vector toward each axial neighbour (index = Facing), on the ground plane. */
  readonly neighbourDirs: readonly (IScreenPoint | null)[];
}

export interface IFogProbe {
  readonly unitId: string;
  readonly rendered: boolean;
  readonly neutralContact: boolean;
  readonly hasModel: boolean;
  readonly labelled: boolean;
  readonly baseSamples: readonly IPickSample[];
}

export interface ITabletopProbe {
  readonly mode: string | null;
  readonly step: number;
  /** Largest mismatch between a transformed SVG box and its browser bounds. */
  readonly ctmBoxDelta: number;
  readonly raisedTop: readonly IPickSample[];
  readonly walls: readonly {
    readonly edge: string | null;
    readonly drop: number;
    readonly screenHeight: number;
  }[];
  readonly wallSamples: readonly IPickSample[];
  readonly units: readonly IUnitProbe[];
  readonly fogged: readonly IFogProbe[];
  readonly occupied: Readonly<Record<string, string | null>>;
}

/**
 * Flat-top axial neighbours by Facing (N, NE, SE, S, SW, NW): the board's
 * coordinate convention (`Facing` in `packages/engine/src/types/gameplay/HexGridInterfaces.ts`
 * with north straight up), not projection math.
 */
export const FACING_NEIGHBOUR_OFFSETS: readonly IAxial[] = [
  { q: 0, r: -1 },
  { q: 1, r: -1 },
  { q: 1, r: 0 },
  { q: 0, r: 1 },
  { q: -1, r: 1 },
  { q: -1, r: 0 },
];

export function hexTestId(hex: IAxial): string {
  return `hex-${hex.q}-${hex.r}`;
}

/** Screen angle in degrees clockwise from screen up. */
export function screenAngle(v: IScreenPoint): number {
  return ((Math.atan2(v.x, -v.y) * 180) / Math.PI + 360) % 360;
}

export function angleGap(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** Index of the neighbour direction closest to `arrow`, with its gap. */
export function nearestFacing(
  arrow: IScreenPoint,
  dirs: readonly (IScreenPoint | null)[],
): { readonly facing: number; readonly gap: number } {
  const arrowAngle = screenAngle(arrow);
  let best = { facing: -1, gap: Infinity };
  dirs.forEach((dir, facing) => {
    if (!dir) return;
    const gap = angleGap(arrowAngle, screenAngle(dir));
    if (gap < best.gap) best = { facing, gap };
  });
  return best;
}

/** Click at a screen point and return the owner the real click event reached. */
export async function realClickOwner(
  page: Page,
  point: IScreenPoint,
): Promise<string | null> {
  await page.evaluate(() => {
    const w = window as unknown as {
      __tabletopClicks?: (string | null)[];
    };
    if (!w.__tabletopClicks) {
      w.__tabletopClicks = [];
      document.addEventListener(
        'click',
        (event) => {
          let owner: string | null = null;
          for (
            let node = event.target as Element | null;
            node;
            node = node.parentElement
          ) {
            const id = node.getAttribute('data-testid');
            if (
              id &&
              (/^hex-(-?\d+)-(-?\d+)$/.test(id) || id.startsWith('unit-token-'))
            ) {
              owner = id;
              break;
            }
          }
          w.__tabletopClicks?.push(owner);
        },
        true,
      );
    }
    w.__tabletopClicks.length = 0;
  });
  await page.mouse.click(point.x, point.y);
  return page.evaluate(() => {
    const clicks = (
      window as unknown as { __tabletopClicks?: (string | null)[] }
    ).__tabletopClicks;
    return clicks && clicks.length > 0 ? (clicks[0] ?? null) : null;
  });
}

/** Wait until the board's projected geometry stops changing between frames. */
export async function waitForStableBoard(
  page: Page,
  probeHex: IAxial,
): Promise<void> {
  const signature = () =>
    page.evaluate((id) => {
      const layer = document.querySelector(
        '[data-testid="map-projection-layer"]',
      );
      const cell = document.querySelector(`[data-testid="${id}"]`);
      const box = cell?.getBoundingClientRect();
      return [
        layer?.getAttribute('transform') ?? '',
        layer?.getAttribute('data-isometric-rotation-step') ?? '',
        box
          ? [box.x, box.y, box.width, box.height]
              .map((n) => n.toFixed(1))
              .join(',')
          : 'none',
      ].join('|');
    }, hexTestId(probeHex));
  let previous = '';
  await expect
    .poll(
      async () => {
        const current = await signature();
        const stable = current === previous;
        previous = current;
        return stable;
      },
      { intervals: [150, 150, 250, 400], timeout: 10_000 },
    )
    .toBe(true);
}

/** One DOM pass: owners at sampled points plus heading and neighbour vectors. */
export async function probeTabletopBoard(
  page: Page,
  request: ITabletopProbeRequest,
): Promise<ITabletopProbe> {
  return page.evaluate(
    ({ request: req, offsets }) => {
      const HEX_ID = /^hex-(-?\d+)-(-?\d+)$/;
      const svg = document.querySelector('[data-testid="hex-grid"]');
      if (!(svg instanceof SVGSVGElement)) throw new Error('hex-grid missing');
      const svgBox = svg.getBoundingClientRect();
      const layer = document.querySelector(
        '[data-testid="map-projection-layer"]',
      );

      const ownerOf = (el: Element | null): string | null => {
        for (let node = el; node; node = node.parentElement) {
          const id = node.getAttribute('data-testid');
          if (id && (HEX_ID.test(id) || id.startsWith('unit-token-')))
            return id;
        }
        return null;
      };
      const toScreen = (m: DOMMatrix, x: number, y: number) => {
        const p = new DOMPoint(x, y).matrixTransform(m);
        return { x: p.x, y: p.y };
      };
      const pathPoints = (d: string): { x: number; y: number }[] => {
        const nums = (d.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
        const pts: { x: number; y: number }[] = [];
        for (let i = 0; i + 1 < nums.length; i += 2)
          pts.push({ x: nums[i]!, y: nums[i + 1]! });
        return pts;
      };
      const inPolygon = (
        p: { x: number; y: number },
        poly: readonly { x: number; y: number }[],
      ) => {
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const a = poly[i]!;
          const b = poly[j]!;
          if (
            a.y > p.y !== b.y > p.y &&
            p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
          )
            inside = !inside;
        }
        return inside;
      };
      const pickable = (p: { x: number; y: number }) => {
        if (
          p.x < svgBox.left + 1 ||
          p.y < svgBox.top + 1 ||
          p.x > Math.min(svgBox.right, innerWidth) - 1 ||
          p.y > Math.min(svgBox.bottom, innerHeight) - 1
        )
          return null;
        const hit = document.elementFromPoint(p.x, p.y);
        // HTML controls and tooltips over the board are not board picks.
        return hit && svg.contains(hit) ? hit : null;
      };
      const paintedAt = (
        geoms: readonly SVGGeometryElement[],
        p: { x: number; y: number },
      ) =>
        geoms.some((g) => {
          const m = g.getScreenCTM();
          if (!m) return false;
          const local = new DOMPoint(p.x, p.y).matrixTransform(m.inverse());
          return g.isPointInFill(local);
        });
      const paintedGeoms = (root: Element | null) =>
        root
          ? Array.from(
              root.querySelectorAll<SVGGeometryElement>(
                'path,polygon,circle,ellipse,rect,polyline',
              ),
            ).filter((g) => {
              const css = getComputedStyle(g);
              return css.fill !== 'none' && css.visibility !== 'hidden';
            })
          : [];

      // Every board hex: hit path, local centre, screen top polygon.
      const hexes = new Map<
        string,
        {
          path: SVGPathElement;
          local: { x: number; y: number };
          screen: { x: number; y: number }[];
        }
      >();
      for (const cell of Array.from(
        document.querySelectorAll('[data-testid^="hex-"]'),
      )) {
        const id = cell.getAttribute('data-testid') ?? '';
        if (!HEX_ID.test(id)) continue;
        const path = cell.querySelector<SVGPathElement>(
          ':scope > path[pointer-events="all"]',
        );
        const m = path?.getScreenCTM();
        if (!path || !m) continue;
        const local = pathPoints(path.getAttribute('d') ?? '');
        if (local.length < 6) continue;
        const centre = {
          x: local.reduce((s, p) => s + p.x, 0) / local.length,
          y: local.reduce((s, p) => s + p.y, 0) / local.length,
        };
        hexes.set(id, {
          path,
          local: centre,
          screen: local.map((p) => toScreen(m, p.x, p.y)),
        });
      }
      const idOf = (h: { q: number; r: number }) => `hex-${h.q}-${h.r}`;

      // Raised top: grid inside the polygon shrunk about its centroid.
      const raisedId = idOf(req.raisedHex);
      const raised = hexes.get(raisedId);
      if (!raised) throw new Error(`${raisedId} missing`);
      const cx = raised.screen.reduce((s, p) => s + p.x, 0) / 6;
      const cy = raised.screen.reduce((s, p) => s + p.y, 0) / 6;
      // A three-level step on a compressed slope can overlap only the
      // outer third of this face. Include the edges while keeping clear
      // of any antialiased single-pixel seam.
      const inner = raised.screen.map((p) => ({
        x: cx + (p.x - cx) * 0.9,
        y: cy + (p.y - cy) * 0.9,
      }));
      const xs = raised.screen.map((p) => p.x);
      const ys = raised.screen.map((p) => p.y);
      const layoutBox = raised.path.getBoundingClientRect();
      // getBoundingClientRect in Blink transforms the four corners of
      // getBBox(), not the six vertices of the hex. At 60° the former is
      // larger. Verify the transform independently, and use only painted
      // polygon vertices for real top and overlap samples below.
      const localBox = raised.path.getBBox();
      const matrix = raised.path.getScreenCTM()!;
      const corners = [localBox.x, localBox.x + localBox.width].flatMap((x) =>
        [localBox.y, localBox.y + localBox.height].map((y) =>
          toScreen(matrix, x, y),
        ),
      );
      const boxError = (x: number[], y: number[]) =>
        Math.max(
          Math.abs(Math.min(...x) - layoutBox.left),
          Math.abs(Math.max(...x) - layoutBox.right),
          Math.abs(Math.min(...y) - layoutBox.top),
          Math.abs(Math.max(...y) - layoutBox.bottom),
        );
      const ctmBoxDelta = Math.max(
        Math.abs(cx - (layoutBox.left + layoutBox.right) / 2),
        Math.abs(cy - (layoutBox.top + layoutBox.bottom) / 2),
        // Engines can report tight geometry bounds or the transformed box.
        Math.min(
          boxError(xs, ys),
          boxError(
            corners.map((p) => p.x),
            corners.map((p) => p.y),
          ),
        ),
      );
      const raisedTop: {
        x: number;
        y: number;
        owner: string | null;
        underHexes: string[];
      }[] = [];
      const divisions = 18;
      for (let i = 0; i <= divisions; i += 1) {
        for (let j = 0; j <= divisions; j += 1) {
          const p = {
            x:
              Math.min(...xs) +
              ((Math.max(...xs) - Math.min(...xs)) * i) / divisions,
            y:
              Math.min(...ys) +
              ((Math.max(...ys) - Math.min(...ys)) * j) / divisions,
          };
          if (!inPolygon(p, inner)) continue;
          const hit = pickable(p);
          if (!hit) continue;
          const underHexes = Array.from(hexes.entries())
            .filter(([id, h]) => id !== raisedId && inPolygon(p, h.screen))
            .map(([id]) => id);
          raisedTop.push({ ...p, owner: ownerOf(hit), underHexes });
        }
      }

      // Exposed side walls of the wall hex: bilinear samples, painted only.
      const wallCell = document.querySelector(
        `[data-testid="${idOf(req.wallHex)}"]`,
      );
      const wallPaths = Array.from(
        wallCell?.querySelectorAll<SVGPathElement>(
          '[data-testid="tabletop-tile-walls"] path',
        ) ?? [],
      );
      const walls: {
        edge: string | null;
        drop: number;
        screenHeight: number;
      }[] = [];
      const wallSamples: { x: number; y: number; owner: string | null }[] = [];
      for (const wall of wallPaths) {
        const m = wall.getScreenCTM();
        if (!m) continue;
        const quad = pathPoints(wall.getAttribute('d') ?? '').map((p) =>
          toScreen(m, p.x, p.y),
        );
        const box = wall.getBoundingClientRect();
        walls.push({
          edge: wall.getAttribute('data-wall-edge'),
          drop: Number(wall.getAttribute('data-wall-drop') ?? 0),
          screenHeight: box.height,
        });
        if (quad.length < 4) continue;
        const [a, b, c, d] = quad as [
          { x: number; y: number },
          { x: number; y: number },
          { x: number; y: number },
          { x: number; y: number },
        ];
        for (const u of [0.2, 0.35, 0.5, 0.65, 0.8]) {
          for (const v of [0.25, 0.5, 0.75]) {
            const top = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
            const bottom = {
              x: d.x + (c.x - d.x) * u,
              y: d.y + (c.y - d.y) * u,
            };
            const p = {
              x: top.x + (bottom.x - top.x) * v,
              y: top.y + (bottom.y - top.y) * v,
            };
            if (!paintedAt([wall], p)) continue;
            const hit = pickable(p);
            if (hit) wallSamples.push({ ...p, owner: ownerOf(hit) });
          }
        }
      }

      // Units: painted body samples, arrow vector, ground neighbour vectors.
      const units = req.units.map(({ unitId, hex }) => {
        const token = document.querySelector(
          `[data-testid="unit-token-${unitId}"]`,
        );
        const model = token?.querySelector(
          '[data-testid="tabletop-mech-model"]',
        );
        const geoms = paintedGeoms(model ?? null);
        const bodySamples: { x: number; y: number; owner: string | null }[] =
          [];
        if (model) {
          const box = model.getBoundingClientRect();
          for (let i = 1; i < 10; i += 1) {
            for (let j = 1; j < 12; j += 1) {
              const p = {
                x: box.left + (box.width * i) / 10,
                y: box.top + (box.height * j) / 12,
              };
              if (!paintedAt(geoms, p)) continue;
              const hit = pickable(p);
              if (hit) bodySamples.push({ ...p, owner: ownerOf(hit) });
            }
          }
        }
        const arrowEl = document.querySelector<SVGPolygonElement>(
          `[data-testid="tabletop-label"][data-unit-id="${unitId}"] [data-testid="tabletop-heading-arrow"]`,
        );
        let arrow: { x: number; y: number } | null = null;
        const am = arrowEl?.getScreenCTM();
        if (arrowEl && am && arrowEl.points.length >= 4) {
          const pt = (i: number) =>
            toScreen(am, arrowEl.points[i]!.x, arrowEl.points[i]!.y);
          const tip = pt(0);
          const right = pt(1);
          const left = pt(arrowEl.points.length - 1);
          arrow = {
            x: tip.x - (right.x + left.x) / 2,
            y: tip.y - (right.y + left.y) / 2,
          };
        }
        const own = hexes.get(idOf(hex));
        const om = own?.path.getScreenCTM();
        const neighbourDirs = offsets.map((o) => {
          if (!own || !om) return null;
          // Ground-plane delta between real DOM hex centres, mapped by the
          // linear part of the board CTM (lift is a translation, so it drops).
          const fwd = hexes.get(idOf({ q: hex.q + o.q, r: hex.r + o.r }));
          const back = hexes.get(idOf({ q: hex.q - o.q, r: hex.r - o.r }));
          const sign = fwd ? 1 : back ? -1 : 0;
          const other = fwd ?? back;
          if (!other || sign === 0) return null;
          const dx = (other.local.x - own.local.x) * sign;
          const dy = (other.local.y - own.local.y) * sign;
          return { x: om.a * dx + om.c * dy, y: om.b * dx + om.d * dy };
        });
        return { unitId, bodySamples, arrow, neighbourDirs };
      });

      const fogged = req.fogged.map(({ unitId }) => {
        const token = document.querySelector(
          `[data-testid="unit-token-${unitId}"]`,
        );
        const contact = token?.querySelector(
          `[data-testid="unknown-contact-${unitId}"]`,
        );
        const box = token?.getBoundingClientRect();
        const baseSamples: { x: number; y: number; owner: string | null }[] =
          [];
        const geoms = paintedGeoms(contact ?? null);
        if (contact) {
          const mb = contact.getBoundingClientRect();
          for (let i = 1; i < 8; i += 1) {
            for (let j = 1; j < 8; j += 1) {
              const p = {
                x: mb.left + (mb.width * i) / 8,
                y: mb.top + (mb.height * j) / 8,
              };
              if (!paintedAt(geoms, p)) continue;
              const hit = pickable(p);
              if (hit) baseSamples.push({ ...p, owner: ownerOf(hit) });
            }
          }
        }
        return {
          unitId,
          rendered: Boolean(box && box.width > 0 && box.height > 0),
          neutralContact: Boolean(contact),
          hasModel: Boolean(
            token?.querySelector('[data-testid="tabletop-mech-model"]'),
          ),
          labelled: Boolean(
            document.querySelector(
              `[data-testid="tabletop-label"][data-unit-id="${unitId}"]`,
            ),
          ),
          baseSamples,
        };
      });

      const occupied: Record<string, string | null> = {};
      for (const tile of Array.from(
        document.querySelectorAll('[data-testid^="tabletop-tile-"]'),
      )) {
        const id = tile.getAttribute('data-testid') ?? '';
        if (/^tabletop-tile-(-?\d+)-(-?\d+)$/.test(id))
          occupied[id] = tile.getAttribute('data-tabletop-occupied');
      }

      return {
        mode: layer?.getAttribute('data-projection-mode') ?? null,
        step: Number(layer?.getAttribute('data-isometric-rotation-step') ?? -1),
        ctmBoxDelta,
        raisedTop,
        walls,
        wallSamples,
        units,
        fogged,
        occupied,
      };
    },
    { request, offsets: FACING_NEIGHBOUR_OFFSETS },
  );
}
