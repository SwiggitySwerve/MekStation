/** What the screens call each bomb and say of it. */
import type { BombType } from '@/utils/gameplay/aerospace/bombs';

import { BOMBS } from '@/utils/gameplay/aerospace/bombs';
import { LASER_GUIDED_BONUS } from '@/utils/gameplay/bombAttack';

export const BOMB_LABELS = {
  he: 'HE Bombs',
  cluster: 'Cluster Bombs',
  laserGuided: 'Laser-Guided Bombs',
  inferno: 'Inferno Bombs',
} as const satisfies Record<BombType, string>;

export const BOMB_EFFECTS = {
  he: `An HE bomb deals ${BOMBS.he.damage} damage to everyone in its hex.`,
  cluster: `A cluster bomb deals ${BOMBS.cluster.damage} damage to everyone in its hex and in the six around it.`,
  laserGuided: `A laser-guided bomb deals ${BOMBS.laserGuided.damage} damage to everyone in its hex. It needs ${LASER_GUIDED_BONUS} less to hit when TAG marks an enemy there this turn.`,
  inferno:
    'An inferno bomb hits everyone in its hex like 5 inferno missiles. With Starting Fires on, the hex burns, bare ground too.',
} as const satisfies Record<BombType, string>;
