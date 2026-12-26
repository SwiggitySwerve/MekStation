/** What the screens call each bomb and say of it. */
import type { BombType, LoadType } from '@/utils/gameplay/aerospace/bombs';

import { BOMBS } from '@/utils/gameplay/aerospace/bombs';
import { THUNDER_DENSITY } from '@/utils/gameplay/minefields/scatteredMines';

export const BOMB_LABELS = {
  he: 'HE Bombs',
  cluster: 'Cluster Bombs',
  laserGuided: 'Laser-Guided Bombs',
  inferno: 'Inferno Bombs',
  thunder: 'Thunder Bombs',
  fuelAirSmall: 'Small Fuel-Air Bombs',
  fuelAirLarge: 'Large Fuel-Air Bombs',
} as const satisfies Record<BombType, string>;

/** The labels of all it may load: bombs, and weapons in their place. */
export const LOAD_LABELS = {
  ...BOMB_LABELS,
  rocketPod: 'Rocket Launcher Pods',
  tagPod: 'TAG Pods',
  airToAirArrow: 'Air-to-Air Arrow Missiles',
  lightAirToAir: 'Light Air-to-Air Missiles',
} as const satisfies Record<LoadType, string>;

const fuelAir = (size: string, damage: string, rings: string) =>
  `A ${size} fuel-air bomb deals ${damage} damage to everyone in its hex and in the ${rings} rings around it. It may kill infantry outright, up to 7 hexes away, light hexes and clear mines. Thin air halves its damage; without air it does nothing.`;

export const BOMB_EFFECTS = {
  he: `An HE bomb deals ${BOMBS.he.damage} damage to everyone in its hex.`,
  cluster: `A cluster bomb deals ${BOMBS.cluster.damage} damage to everyone in its hex and in the six around it.`,
  laserGuided: `A laser-guided bomb deals ${BOMBS.laserGuided.damage} damage to everyone in its hex.`,
  inferno:
    'An inferno bomb hits everyone in its hex like 5 inferno missiles. With Starting Fires on, the hex burns, bare ground too.',
  thunder: `A Thunder bomb does no damage. It lays mines of strength ${THUNDER_DENSITY} in its hex and in the six around it.`,
  fuelAirSmall: fuelAir('small', '20, 10 and 5', 'two'),
  fuelAirLarge: fuelAir('large', '30, 20, 10 and 5', 'three'),
} as const satisfies Record<BombType, string>;
