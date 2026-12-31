/**
 * Printed texture plates shared by the flat and tilted boards. Each plate
 * spans several hexes. Brush marks wrap at its edges, and are batched by
 * pigment so the number of SVG nodes is independent of map size.
 * @spec docs/features/playing-a-battle.md
 */
import React, { useEffect, useRef } from 'react';

import type { TabletopSurfaceKind } from '../tabletop/TabletopTile.surface';

import { createSceneryRandom } from '../tabletop/sceneryRandom';
import { terrainInk } from '../tabletop/terrainInk';
import { ClimateGroundMarks, isClimateGround } from './ClimateGroundPlate';
import {
  GROUND_RASTER_FRAME,
  paintGroundRasters,
  useGroundRasters,
} from './groundRaster';
import {
  GROUND_PLATE,
  isNaturalGround,
  NaturalGroundMarks,
  wrapGroundBrush as wrap,
} from './NaturalGroundPlate';

export const groundPaint = (kind: TabletopSurfaceKind): string =>
  `url(#ground-${kind})`;

const { width: WIDTH, height: HEIGHT } = GROUND_PLATE;

// Relative paths. A brush crosses at most one neighbour of the repeating plate.
type Brush = readonly [shadow: string, light: string];
const BROKEN_BRICK: Brush = ['l1-3 7 2-1 4-7-2z', 'l1-3 7 2-1 2z'];
const CRACK: Brush = [
  'l7-6 6 1 7-6-6 7-5-.5 2 6 6 4-7-3-3-7z',
  'm2 0l6-5 5 1-5 .2z m12 4l8-4-5 4z',
];
const CHIPS: Brush = [
  'l2-1 2 1-2 1.5z m6-3l2-.4-.5 1.4z',
  'l2-1 2 1z m-2 3l2-1 1 1z',
];

interface IPlate {
  readonly brush: Brush;
  readonly clusters: number;
  readonly marks: number;
  readonly accent?: Brush;
}

const PLATES: Readonly<Partial<Record<TabletopSurfaceKind, IPlate>>> = {
  pavement: { brush: CHIPS, clusters: 20, marks: 2, accent: CRACK },
  industrial: { brush: CHIPS, clusters: 18, marks: 3, accent: BROKEN_BRICK },
};

/** Broad, uneven washes show through the smaller strokes when zoomed out. */
function wash(seed: number): string {
  const rng = createSceneryRandom(9, 6, seed);
  let path = '';
  for (let n = 0; n < 16; n++) {
    const x = rng.int(0, WIDTH - 1);
    const y = rng.int(0, HEIGHT - 1);
    const a = rng.int(9, 22);
    const b = rng.int(5, 15);
    const d = `q${a} ${-b} ${2 * a} ${-b}t${a} -3l-4 5q${a} -3 ${a} 3l-8 2q-7 ${b} ${-2 * a} ${b}t${-2 * a + 12} 3z`;
    path += wrap(x, y, d, 4 * a + 8);
  }
  return path;
}

const SHADE_WASH = wash(21);
const SUN_WASH = wash(52);

function flecks({ brush, clusters, marks, accent }: IPlate): Brush {
  const rng = createSceneryRandom(47, 11, 3);
  let dark = '';
  let light = '';
  for (let group = 0; group < clusters; group++) {
    const x = rng.int(0, WIDTH - 1);
    const y = rng.int(0, HEIGHT - 1);
    for (let n = 0; n < marks; n++) {
      const [shade, glint] = n === 0 && accent ? accent : brush;
      const px = (x + rng.int(-14, 14) + WIDTH) % WIDTH;
      const py = (y + rng.int(-10, 10) + HEIGHT) % HEIGHT;
      dark += wrap(px, py, shade, 38);
      light += wrap(px, py, glint, 38);
    }
  }
  return [dark, light];
}

function joints(spacing: number): string {
  let d = '';
  for (let y = 0; y < HEIGHT; y += spacing) {
    d += `M0,${y + 0.5}h${WIDTH}`;
    for (let x = ((y / spacing) % 2) * 12; x < WIDTH; x += 24)
      d += `M${x + 0.5},${y}v${spacing}`;
  }
  return d;
}

const JOINTS = joints(16);

function StampedMarks({
  kind,
  plate,
}: {
  readonly kind: TabletopSurfaceKind;
  readonly plate: IPlate;
}): React.ReactElement {
  const { light, dark } = terrainInk[kind];
  const [shade, glint] = flecks(plate);
  return (
    <>
      <path d={SHADE_WASH} fill={dark} opacity={0.11} />
      <path d={SUN_WASH} fill={light} opacity={0.12} />
      <g fill="none">
        <path d={JOINTS} stroke={dark} strokeWidth={0.85} opacity={0.36} />
        <path
          d={JOINTS}
          transform="translate(0 1.5)"
          stroke={light}
          strokeWidth={0.8}
          opacity={0.35}
        />
      </g>
      <path d={shade} fill={dark} opacity={0.29} />
      <path d={glint} fill={light} opacity={0.38} />
    </>
  );
}

/** Decode before painting: a tile must not appear without its marks first. */
const DECODE_FIRST = { decoding: 'sync' } as const;

interface IGroundPlateProps {
  readonly id: string;
  readonly image: string | undefined;
  readonly transform?: string;
  /** The drawn marks: the source of the image, and the art until it is ready. */
  readonly children: React.ReactNode;
}

function GroundPlate({
  id,
  image,
  transform,
  children,
}: IGroundPlateProps): React.ReactElement {
  return (
    <pattern
      id={id}
      patternUnits="userSpaceOnUse"
      width={WIDTH}
      height={HEIGHT}
      patternTransform={transform}
    >
      {image ? (
        <image
          {...GROUND_RASTER_FRAME}
          {...DECODE_FIRST}
          href={image}
          preserveAspectRatio="none"
        />
      ) : (
        children
      )}
    </pattern>
  );
}

function GroundMarks({
  kind,
}: {
  readonly kind: TabletopSurfaceKind;
}): React.ReactElement | null {
  if (isNaturalGround(kind)) return <NaturalGroundMarks kind={kind} />;
  if (isClimateGround(kind)) return <ClimateGroundMarks kind={kind} />;
  const plate = PLATES[kind];
  return plate ? <StampedMarks kind={kind} plate={plate} /> : null;
}

const KINDS = Object.keys(terrainInk) as TabletopSurfaceKind[];

/** All interactive terrain in this SVG shares a single, fixed set of plates. */
export const GroundPatterns = React.memo(
  function GroundPatterns(): React.ReactElement {
    const images = useGroundRasters();
    const plates = useRef<SVGGElement>(null);
    useEffect(() => {
      const drawn = plates.current?.querySelectorAll('pattern');
      if (drawn) void paintGroundRasters(Array.from(drawn));
    }, []);
    return (
      <g ref={plates}>
        <GroundPlate id="ground-wash" image={images?.get('ground-wash')}>
          <path d={SHADE_WASH} fill="#293928" opacity={0.075} />
          <path d={SUN_WASH} fill="#fff4cd" opacity={0.09} />
        </GroundPlate>
        {KINDS.map((kind) => (
          <GroundPlate
            key={kind}
            id={`ground-${kind}`}
            image={images?.get(`ground-${kind}`)}
            transform={kind === 'field' ? 'rotate(-28)' : undefined}
          >
            <GroundMarks kind={kind} />
          </GroundPlate>
        ))}
      </g>
    );
  },
);
