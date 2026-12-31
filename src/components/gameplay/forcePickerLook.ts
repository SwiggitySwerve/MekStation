import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import { sideLook } from './sideLook';

// Setup and results use the app's card palette, outside the battle window.
const FORCE_STYLES = {
  allied: {
    badge: 'cyan',
    text: 'text-cyan-400',
    border: 'border-cyan-500/30',
    // The card's own edge colour outweighs `border` without `!`.
    frame: 'border-cyan-500/30!',
    card: 'border-cyan-700/50 bg-cyan-900/20',
    bar: 'bg-cyan-500',
    probability: 'bg-blue-600',
  },
  opposing: {
    badge: 'red',
    text: 'text-red-400',
    border: 'border-red-500/30',
    frame: 'border-red-500/30!',
    card: 'border-red-700/50 bg-red-900/20',
    bar: 'bg-red-500/70',
    probability: 'bg-red-600',
  },
} as const;

/** The two-force screens use the app's cyan and red variants. */
export function pickerLook(
  side: 'player' | 'opponent',
): (typeof FORCE_STYLES)[keyof typeof FORCE_STYLES] {
  return sideLook(side as GameSide, null).tone === 'opposing'
    ? FORCE_STYLES.opposing
    : FORCE_STYLES.allied;
}
