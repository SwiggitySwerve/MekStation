/**
 * Geometry for the compact facing bubble. Every point is placed on a
 * flat-top ground hex first and then passed through the map's own
 * `projectMapPoint`, so the outline, map-north tick and arrow show the same
 * camera step and foreshortening as the board instead of a rotated icon.
 * Without a tabletop projection the hex is drawn flat and unrotated.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { projectMapPoint } from '@/components/gameplay/HexMapDisplay/projection';

interface IGlyphPoint {
  readonly x: number;
  readonly y: number;
}

export interface ICompactFacingGlyph {
  readonly size: number;
  readonly centre: number;
  /** Camera step drawn, or null on the flat map. */
  readonly step: number | null;
  /** Rounded clockwise screen degrees from up for the arrow. */
  readonly heading: number;
  /** SVG `points` for the projected hex outline. */
  readonly outline: string;
  readonly north: {
    readonly x1: number;
    readonly y1: number;
    readonly x2: number;
    readonly y2: number;
  };
  readonly tail: IGlyphPoint;
  readonly tip: IGlyphPoint;
  /** SVG `points` for the open arrowhead. */
  readonly head: string;
}

function mod6(n: number): number {
  const k = Math.round(n) % 6;
  return k < 0 ? k + 6 : k;
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}

/** Ground direction toward edge `e`: north turned clockwise by e × 60°. */
function edgeDirection(e: number): IGlyphPoint {
  const t = (e * Math.PI) / 3;
  return { x: Math.sin(t), y: -Math.cos(t) };
}

export function compactFacingGlyph(
  facing: number,
  rotationStep: number | undefined,
  size = 36,
): ICompactFacingGlyph {
  const f = mod6(facing);
  const step = rotationStep === undefined ? null : mod6(rotationStep);
  const centre = size / 2;
  // Ground circumradius; the projected hex stays inside the box.
  const R = centre * 0.9;
  const A = (R * Math.sqrt(3)) / 2;
  const pt = (x: number, y: number): IGlyphPoint => {
    const p =
      step === null
        ? projectMapPoint({ x, y }, 'topDown')
        : projectMapPoint({ x, y }, 'tabletop', step);
    return { x: round(centre + p.x), y: round(centre + p.y) };
  };
  const xy = (p: IGlyphPoint) => `${p.x},${p.y}`;

  const outline: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    outline.push(xy(pt(R * Math.cos(a), R * Math.sin(a))));
  }

  // Map north: a short stroke along the middle of ground edge 0.
  const nd = edgeDirection(0);
  const tangent = { x: -nd.y, y: nd.x };
  const half = R * 0.24;
  const n1 = pt(nd.x * A - tangent.x * half, nd.y * A - tangent.y * half);
  const n2 = pt(nd.x * A + tangent.x * half, nd.y * A + tangent.y * half);

  // Arrow built in the ground plane along the chosen facing.
  const d = edgeDirection(f);
  const side = { x: -d.y, y: d.x };
  const tipGround = { x: d.x * A * 0.8, y: d.y * A * 0.8 };
  const back = A * 0.38;
  const wing = A * 0.3;
  const tail = pt(-d.x * A * 0.42, -d.y * A * 0.42);
  const tip = pt(tipGround.x, tipGround.y);
  const w1 = pt(
    tipGround.x - d.x * back + side.x * wing,
    tipGround.y - d.y * back + side.y * wing,
  );
  const w2 = pt(
    tipGround.x - d.x * back - side.x * wing,
    tipGround.y - d.y * back - side.y * wing,
  );

  // Heading from the unrounded projection of the facing direction.
  const dir =
    step === null
      ? projectMapPoint(d, 'topDown')
      : projectMapPoint(d, 'tabletop', step);
  const heading =
    Math.round(((Math.atan2(dir.x, -dir.y) * 180) / Math.PI + 360) % 360) % 360;

  return {
    size,
    centre,
    step,
    heading,
    outline: outline.join(' '),
    north: { x1: n1.x, y1: n1.y, x2: n2.x, y2: n2.y },
    tail,
    tip,
    head: [w1, tip, w2].map(xy).join(' '),
  };
}
