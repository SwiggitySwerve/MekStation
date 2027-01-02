import type { AppIconName } from '@/components/ui/AppIcon';

import {
  MAP_ARC_PAINT,
  MAP_ARRIVAL_PAINT,
  MAP_ARTILLERY_PAINT,
  MAP_COVER_RIM,
  MAP_EXIT_PAINT,
  MAP_FIRE_PAINT,
  MAP_FRONT_EDGE,
  MAP_HEX_PAINT,
  MAP_MINE_PAINT,
  MAP_OBJECTIVE_PAINT,
  MAP_PIN_PAINT,
  MAP_SENSOR_EDGE,
  MAP_SIGHT_PAINT,
  MAP_SMOKE_PAINT,
  MAP_TOLD_PAINT,
  MAP_TUNNEL_PAINT,
  type IMapPaint,
  type MapFillStrengths,
} from '@/constants/mapOverlays';

import { movementCostBandFill } from './MovementCostOverlay.projection';

export interface IMapKeyEntry {
  /** The `data-map-key` value the painted element carries. */
  readonly id: string;
  readonly label: string;
  readonly fill?: string;
  readonly fillOpacity?: number;
  readonly edge?: string;
  readonly dash?: string;
  readonly keyline?: string;
  readonly pattern?: string;
  /** The shared icon the map marks it with, instead of a shape. */
  readonly icon?: AppIconName;
  readonly shape?: 'hex' | 'partial' | 'dot' | 'chevron' | 'bar';
  /** The movement legend already explains this one. */
  readonly inMovementLegend?: boolean;
}

/** Every paint the key can explain, in the order it lists them. */
export function mapKeyEntries(
  strengths: MapFillStrengths,
): readonly IMapKeyEntry[] {
  const hex = (
    id: keyof typeof MAP_HEX_PAINT,
    label: string,
    fillOpacity: number,
    extra: Partial<IMapKeyEntry> = {},
  ): IMapKeyEntry => {
    const paint: IMapPaint = MAP_HEX_PAINT[id];
    return { id, label, fillOpacity, ...paint, ...extra };
  };
  const band = { inMovementLegend: true };
  const arc = (
    side: keyof typeof MAP_ARC_PAINT,
    label: string,
    mark: 'chevron' | 'dot' | 'bar',
  ): readonly IMapKeyEntry[] => [
    {
      id: `arc-${side}`,
      label,
      fill: MAP_ARC_PAINT[side].fill,
      fillOpacity: side === 'side' ? strengths.arcSide : strengths.arcEnd,
      edge: MAP_ARC_PAINT[side].edge,
    },
    // While movement colours own the cells, arcs are drawn as marks alone.
    {
      id: `arc-${side}-mark`,
      label,
      fill: MAP_ARC_PAINT[side].mark,
      shape: mark,
    },
  ];
  const objective = (
    state: keyof typeof MAP_OBJECTIVE_PAINT,
    label: string,
  ): IMapKeyEntry => ({
    id: `objective-${state}`,
    label,
    fillOpacity: 0.35,
    ...MAP_OBJECTIVE_PAINT[state],
  });
  return [
    hex('walk', 'Walk Reach', strengths.movement, band),
    hex('run', 'Run Reach', strengths.movement, band),
    hex('jump', 'Jump Reach', strengths.movement, {
      ...band,
      pattern: 'url(#pattern-jump-range)',
    }),
    hex('reach', 'Movement Reach', strengths.movement),
    hex('blockedMovement', 'Blocked Movement', strengths.movement, {
      ...band,
      pattern: 'url(#pattern-blocked-movement)',
    }),
    hex('path', 'Planned Path', strengths.path),
    hex('attack', 'Weapon Range', strengths.attack),
    hex('blockedAttack', 'Blocked Attack', strengths.attackBlocked),
    hex('legacyRange', 'Range Limit', strengths.legacyRange),
    ...arc('front', 'Front Arc', 'chevron'),
    ...arc('side', 'Left and Right Arcs', 'dot'),
    ...arc('rear', 'Rear Arc', 'bar'),
    {
      id: 'arc-front-edge',
      label: 'Front Arc Edge',
      edge: MAP_FRONT_EDGE.over,
      keyline: MAP_FRONT_EDGE.under,
    },
    {
      id: 'sight-clear',
      label: 'Clear Sight',
      fill: MAP_SIGHT_PAINT.fill,
      fillOpacity: strengths.sight,
      edge: MAP_SIGHT_PAINT.fill,
    },
    {
      id: 'sight-partial',
      label: 'Partial Sight',
      fill: MAP_SIGHT_PAINT.dot,
      shape: 'dot',
      edge: MAP_SIGHT_PAINT.fill,
    },
    {
      id: 'cost-medium',
      label: 'Extra Terrain MP',
      fill: movementCostBandFill('medium'),
      shape: 'dot',
    },
    {
      id: 'cost-high',
      label: 'Heavy Terrain MP',
      fill: movementCostBandFill('high'),
      shape: 'dot',
    },
    {
      id: 'cover-partial',
      label: 'Partial Cover',
      edge: MAP_COVER_RIM.over,
      keyline: MAP_COVER_RIM.under,
      shape: 'partial',
    },
    {
      id: 'cover-full',
      label: 'Full Cover',
      edge: MAP_COVER_RIM.over,
      keyline: MAP_COVER_RIM.under,
    },
    {
      id: 'sensors',
      label: 'Sensor Range',
      edge: MAP_SENSOR_EDGE,
      dash: '4 3',
    },
    {
      id: 'fire',
      label: 'Fire',
      fill: MAP_FIRE_PAINT.fill,
      icon: 'flame',
    },
    {
      id: 'smoke',
      label: 'Smoke',
      fill: MAP_SMOKE_PAINT.fill,
      icon: 'smoke',
    },
    {
      id: 'mines',
      label: 'Minefield',
      fill: MAP_MINE_PAINT.fill,
      icon: 'mine',
    },
    {
      id: 'tunnel',
      label: 'Tunnel Entrance',
      fill: MAP_TUNNEL_PAINT.edge,
      icon: 'tunnel',
    },
    {
      id: 'tunnel-exit',
      label: 'Tunnel Exit, Round a Unit Comes Up',
      fill: MAP_TUNNEL_PAINT.edge,
      icon: 'tunnel-out',
    },
    {
      id: 'artillery',
      label: 'Your Artillery, Round It Lands',
      fill: MAP_ARTILLERY_PAINT.fill,
      icon: 'indirect-fire',
    },
    {
      id: 'arrival-hex',
      label: 'Hex to Arrive In',
      fillOpacity: 0.35,
      ...MAP_ARRIVAL_PAINT,
    },
    {
      id: 'arrival',
      label: 'Your Reinforcement, Round It Arrives',
      fill: MAP_ARRIVAL_PAINT.fill,
      icon: 'location',
    },
    {
      id: 'told',
      label: 'Shown by the Game Master',
      fill: MAP_TOLD_PAINT.fill,
      icon: 'eye',
    },
    {
      id: 'pin',
      label: 'Your Pin',
      fill: MAP_PIN_PAINT.fill,
      shape: 'dot',
    },
    objective('neutral', 'Neutral Objective'),
    objective('friendly', 'Friendly Objective'),
    objective('enemy', 'Enemy Objective'),
    objective('contested', 'Contested Objective'),
    {
      id: 'exit-edge',
      label: 'Exit Edge',
      fillOpacity: 0.3,
      ...MAP_EXIT_PAINT,
    },
  ];
}
