/** What the screens call each bomb and say of it. */
import type { BombType } from '@/utils/gameplay/aerospace/bombs';

import { BOMBS } from '@/utils/gameplay/aerospace/bombs';
import { LASER_GUIDED_BONUS } from '@/utils/gameplay/bombAttack';
import { THUNDER_DENSITY } from '@/utils/gameplay/minefields/thunderMines';

export const BOMB_LABELS = {
  he: 'HE Bombs',
  cluster: 'Cluster Bombs',
  laserGuided: 'Laser-Guided Bombs',
  inferno: 'Inferno Bombs',
  thunder: 'Thunder Bombs',
} as const satisfies Record<BombType, string>;

export const BOMB_EFFECTS = {
  he: `An HE bomb deals ${BOMBS.he.damage} damage to everyone in its hex.`,
  cluster: `A cluster bomb deals ${BOMBS.cluster.damage} damage to everyone in its hex and in the six around it.`,
  laserGuided: `A laser-guided bomb deals ${BOMBS.laserGuided.damage} damage to everyone in its hex. It needs ${LASER_GUIDED_BONUS} less to hit when TAG marks an enemy there this turn.`,
  inferno:
    'An inferno bomb hits everyone in its hex like 5 inferno missiles. With Starting Fires on, the hex burns, bare ground too.',
  thunder: `A Thunder bomb does no damage. It lays mines of strength ${THUNDER_DENSITY} in its hex and in the six around it.`,
} as const satisfies Record<BombType, string>;
