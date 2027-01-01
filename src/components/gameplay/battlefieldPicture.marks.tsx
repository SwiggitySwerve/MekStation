/**
 * What `BattlefieldPicture` draws on top of a hex: the mark of its ground,
 * the dots of a ford and the mark of a start hex.
 * @spec docs/features/playing-a-battle.md
 */
import { MAP_TUNNEL_PAINT } from '@/constants/mapOverlays';
import { TERRAIN_COLORS } from '@/constants/terrain';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { GROUND_COLORS, type WorksPart } from './battlefieldPicture.model';
import { TRENCH_STROKES } from './terrain/TrenchLine';

/** White dots round the middle of a ford. */
const FORD_DOTS = [
  [-8, 3],
  [8, 3],
  [0, -8.5],
] as const;
const FORD_DOT_EDGE = '#1e3a5f';
const MARK_GREY = '#374151';
/** Rough and broken ground cover much of a map, so their marks stand back. */
const QUIET_GREY = '#6b7280';
/** On shaded ground the quiet grey is lost, so a mark there is nearly black. */
const DARK_GREY = '#111827';
const QUIET: ReadonlySet<TerrainType> = new Set([
  TerrainType.Rough,
  TerrainType.Rubble,
]);

/** A drawing about 12 units wide for each marked ground: filled, or lines. */
const MARKS: Partial<
  Record<TerrainType, { readonly d: string; readonly filled?: boolean }>
> = {
  [TerrainType.Rough]: {
    d: 'M-6 4l3-5 3 5zM0 5l2.5-4 2.5 4zM-2-2l2.5-3.5 2.5 3.5z',
    filled: true,
  },
  [TerrainType.Rubble]: {
    d: 'M-6 0l4.5-1 1 4.5-4.5 1zM0-5l5 1.5-1.5 4-4-1.5zM1 2h4.5v3.5H1z',
    filled: true,
  },
  [TerrainType.Pavement]: { d: 'M-4.5-4.5h9v9h-9zM0-4.5v9M-4.5 0h9' },
  [TerrainType.Road]: { d: 'M-6-3h12M-6 3h12M-4 0h2M2 0h2' },
  [TerrainType.Bridge]: { d: 'M-7-5l2 2h10l2-2M-7 5l2-2h10l2 2' },
  [TerrainType.Building]: { d: 'M-5 5v-6l5-5 5 5v6z', filled: true },
  [TerrainType.HeavyIndustrial]: {
    d: 'M-6 5v-7l4 3v-3l4 3v-7h3.5V5z',
    filled: true,
  },
  [TerrainType.Mud]: { d: 'M-6-2q2-3 4 0t4 0t4 0M-4 3q2-3 4 0t4 0' },
  [TerrainType.Snow]: { d: 'M0-5v10M-4.3-2.5l8.6 5M-4.3 2.5l8.6-5' },
  [TerrainType.Mines]: {
    d: 'M-3 0a3 3 0 106 0a3 3 0 10-6 0M0-6v3M0 3v3M-6 0h3M3 0h3',
  },
  [TerrainType.Smoke]: {
    d: 'M-5 3a3 3 0 011-5.8a3.8 3.8 0 017 .3a2.8 2.8 0 01.5 5.5z',
  },
  [TerrainType.Trench]: { d: 'M-9 0l3-4 4 8 4-8 4 8 3-4' },
  [TerrainType.Ice]: { d: 'M-8 5l4-3 1-3 4 1 2-4 5-1M1 0l2 4' },
};

/**
 * How a mark shares its hex with a trench: smaller in the upper half, with
 * the trench under it.
 */
const ABOVE_TRENCH = { lift: 5.5, ground: 0.85, works: 0.62 };
export const TRENCH_BELOW = 4;

/**
 * The mark of a ground: grey in a white casing; a crack in ice is white and a
 * trench amber in dark brown.
 * Rough and rubble are nearly black from level 1 up and from -2 down, and on
 * level rock, where the quiet grey has too little contrast.
 */
export function GroundMark({
  mark,
  x,
  y,
  level = 0,
  under,
  aboveTrench,
}: {
  mark: TerrainType;
  x: number;
  y: number;
  level?: number;
  /** The fill it lies on. */
  under?: string;
  aboveTrench?: boolean;
}): React.ReactElement | null {
  const drawing = MARKS[mark];
  if (!drawing) return null;
  const crack = mark === TerrainType.Ice;
  const quiet = QUIET.has(mark);
  const shaded = level >= 1 || level <= -2 || under === GROUND_COLORS.rock.flat;
  const grey = quiet ? (shaded ? DARK_GREY : QUIET_GREY) : MARK_GREY;
  const trench = mark === TerrainType.Trench;
  const scale = (quiet ? 0.8 : 1) * (aboveTrench ? ABOVE_TRENCH.ground : 1);
  const ink = trench ? TERRAIN_COLORS[mark] : crack ? '#fff' : grey;
  return (
    <g
      data-testid={`mark-${mark}`}
      transform={`translate(${x} ${aboveTrench ? y - ABOVE_TRENCH.lift : y})${scale === 1 ? '' : ` scale(${scale})`}`}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        d={drawing.d}
        fill="none"
        stroke={trench ? TRENCH_STROKES[0].color : crack ? '#5b7f99' : '#fff'}
        strokeWidth={trench ? 3.6 : crack ? 2.8 : quiet ? 2 : 3}
      />
      <path
        d={drawing.d}
        fill={drawing.filled ? ink : 'none'}
        stroke={ink}
        strokeWidth={drawing.filled ? 0.5 : 1.4}
      />
    </g>
  );
}

/**
 * Field works, large enough to be told apart on a phone: a rampart is a
 * broad amber bank with its slope hatched, a bunker a black block with a yellow
 * edge and a slit, the entrance of a tunnel the white arch of the board.
 */
export function WorksMark({
  works,
  x,
  y,
  aboveTrench,
}: {
  works: WorksPart;
  x: number;
  y: number;
  aboveTrench?: boolean;
}): React.ReactElement {
  return (
    <g
      data-testid={`mark-${works}`}
      transform={
        aboveTrench
          ? `translate(${x} ${y - ABOVE_TRENCH.lift}) scale(${ABOVE_TRENCH.works})`
          : `translate(${x} ${y})`
      }
    >
      {works === 'rampart' ? (
        <>
          <path
            d="M-12.5 8L-7 -7.5H7L12.5 8Z"
            fill="#f59e0b"
            stroke="#451a03"
            strokeWidth={2}
            strokeLinejoin="round"
          />
          <path
            d="M-5.5 -3L-7.5 4.5M0 -3V4.5M5.5 -3L7.5 4.5"
            stroke="#451a03"
            strokeWidth={2.2}
            strokeLinecap="round"
          />
        </>
      ) : works === 'tunnel' ? (
        <path
          d="M-8.5 8.5V-1a8.5 8.5 0 0117 0V8.5H3.5V1a3.5 3.5 0 00-7 0V8.5Z"
          fill={MAP_TUNNEL_PAINT.fill}
          stroke={MAP_TUNNEL_PAINT.edge}
          strokeWidth={2.4}
          strokeLinejoin="round"
        />
      ) : (
        <>
          <rect
            x={-9}
            y={-7.5}
            width={18}
            height={15}
            fill="#111827"
            stroke="#facc15"
            strokeWidth={2.4}
          />
          <path d="M-5.5 0h11" stroke="#facc15" strokeWidth={3} />
        </>
      )}
    </g>
  );
}

export function FordDots({
  x,
  y,
}: {
  x: number;
  y: number;
}): React.ReactElement {
  return (
    <g data-testid="ford-dots">
      {FORD_DOTS.map(([dx, dy]) => (
        <circle
          key={`${dx},${dy}`}
          cx={x + dx}
          cy={y + dy}
          r={2.6}
          fill="#fff"
          stroke={FORD_DOT_EDGE}
          strokeWidth={1.3}
        />
      ))}
    </g>
  );
}

/** A diamond's top below the middle of its hex, half width and half height. */
const DIAMOND = { top: 4.4, half: 4, high: 3 };
const LARGE_DIAMOND = { top: 4.2, half: 6, high: 3.7 };

/**
 * A solid diamond at the foot of a start hex, under any level number; a
 * larger one where the hexes are drawn small.
 */
export function StartMark({
  x,
  y,
  color,
  large,
  ...data
}: {
  x: number;
  y: number;
  color: string;
  large?: boolean;
  'data-testid'?: string;
  'data-row'?: number;
}): React.ReactElement {
  const { top, half, high } = large ? LARGE_DIAMOND : DIAMOND;
  return (
    <path
      {...data}
      d={`M${x} ${y + top}l${half} ${high}-${half} ${high}-${half}-${high}z`}
      fill={color}
      stroke="#fff"
      strokeWidth={0.9}
    />
  );
}
