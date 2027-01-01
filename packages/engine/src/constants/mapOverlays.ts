import { HEX_COLORS } from '@/constants/hexMap';

/**
 * Fill opacity of every full-hex map overlay. Fills stay light so terrain art
 * reads; the coloured edge carries the meaning. High contrast keeps the
 * heavier fills.
 */
export const MAP_FILL_STRENGTHS = {
  standard: {
    selected: 0.4,
    path: 0.35,
    movement: 0.22,
    attack: 0.22,
    attackBlocked: 0.2,
    legacyRange: 0.12,
    hover: 0.25,
    arcEnd: 0.1,
    arcSide: 0.08,
    sight: 0.22,
  },
  highContrast: {
    selected: 0.7,
    path: 0.6,
    movement: 0.5,
    attack: 0.5,
    attackBlocked: 0.45,
    legacyRange: 0.24,
    hover: 0.4,
    arcEnd: 0.25,
    arcSide: 0.2,
    sight: 0.48,
  },
} as const;

export type MapFillStrengths =
  (typeof MAP_FILL_STRENGTHS)[keyof typeof MAP_FILL_STRENGTHS];

export interface IMapPaint {
  readonly fill: string;
  readonly edge?: string;
  readonly dash?: string;
}

/** Fill and edge of each full-hex overlay, shared with the map key. */
export const MAP_HEX_PAINT = {
  selected: { fill: HEX_COLORS.hexSelected, edge: '#2563eb' },
  path: { fill: HEX_COLORS.pathHighlight, edge: '#1d4ed8' },
  walk: { fill: HEX_COLORS.movementRangeWalk, edge: '#06b6d4' },
  // The run edge is the dashed outline drawn over the fill.
  run: { fill: HEX_COLORS.movementRangeRun, edge: '#854d0e', dash: '5 3' },
  jump: { fill: HEX_COLORS.movementRangeJump, edge: '#dc2626' },
  reach: { fill: HEX_COLORS.movementRange, edge: '#06b6d4' },
  blockedMovement: {
    fill: HEX_COLORS.movementRangeUnreachable,
    edge: '#334155',
  },
  attack: { fill: HEX_COLORS.attackRange, edge: '#dc2626' },
  blockedAttack: {
    fill: HEX_COLORS.movementRangeUnreachable,
    edge: '#334155',
    dash: '3 3',
  },
  legacyRange: {
    fill: HEX_COLORS.attackRangeFallback,
    edge: '#334155',
    dash: '4 3',
  },
  hover: { fill: HEX_COLORS.hexHover, edge: '#64748b' },
} as const satisfies Record<string, IMapPaint>;

export const MAP_ARC_PAINT = {
  front: { fill: '#22c55e', edge: '#16a34a', mark: '#14532d' },
  side: { fill: '#eab308', edge: '#ca8a04', mark: '#713f12' },
  rear: { fill: '#f43f5e', edge: '#e11d48', mark: '#881337' },
} as const;

export const MAP_COVER_RIM = {
  under: 'var(--color-slate-950)',
  over: 'var(--color-emerald-50)',
} as const;

export const MAP_FRONT_EDGE = {
  under: 'var(--color-slate-900)',
  over: 'var(--color-cyan-200)',
} as const;

export const MAP_SIGHT_PAINT = {
  fill: 'var(--color-yellow-300)',
  dot: 'var(--color-yellow-100)',
} as const;

export const MAP_SENSOR_EDGE = '#38bdf8';

/** Minefields that have gone off. */
export const MAP_MINE_PAINT = { fill: '#fb923c', edge: '#431407' } as const;

/** Hexes the player's own artillery is still falling on. */
export const MAP_ARTILLERY_PAINT = {
  fill: '#fda4af',
  edge: '#4c0519',
} as const;

/** Where the player's own reinforcements arrive. */
export const MAP_ARRIVAL_PAINT = { fill: '#bef264', edge: '#365314' } as const;

/** Places of units the player knows only from the game master. */
export const MAP_TOLD_PAINT = { fill: '#c4b5fd', edge: '#2e1065' } as const;

/** Entrances of tunnels: a white arch on violet. */
export const MAP_TUNNEL_PAINT = { fill: '#ffffff', edge: '#7e22ce' } as const;

/** Hexes that burn, and hexes under smoke. */
export const MAP_FIRE_PAINT = { fill: '#fde047', edge: '#7f1d1d' } as const;
export const MAP_SMOKE_PAINT = { fill: '#e2e8f0', edge: '#334155' } as const;

/** A player's own pins, unlike any side, order or objective colour. */
export const MAP_PIN_PAINT = { fill: '#f0abfc', edge: '#701a75' } as const;

/** The board edge a mission sends units over; no side's colour. */
export const MAP_EXIT_PAINT = { fill: '#38bdf8', edge: '#0369a1' } as const;

export const MAP_OBJECTIVE_PAINT = {
  neutral: { fill: '#94a3b8', edge: '#475569' },
  friendly: { fill: '#22c55e', edge: '#15803d' },
  enemy: { fill: '#ef4444', edge: '#b91c1c' },
  contested: { fill: '#f59e0b', edge: '#b45309' },
} as const;
