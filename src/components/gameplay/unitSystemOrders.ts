import type {
  IGameSession,
  MovementEnhancementActivationKind,
} from '@/types/gameplay';

import { mayOrderMovementEnhancement } from '@/utils/gameplay/gameSessionMovementEnhancements';
import {
  mayOrderStealthArmorSwitch,
  orderedStealthArmorOn,
} from '@/utils/gameplay/stealthArmorSwitch';

/** What the player reads on the orders for a unit's own systems. */
export const CLEAR_TURRET_JAM_ORDER = {
  label: 'Clear Turret Jam',
  detail: 'This unit fires no weapons this turn.',
} as const;

export const stealthArmorOrder = (order: 'on' | 'off') => ({
  label: order === 'on' ? 'Stealth Armor On' : 'Stealth Armor Off',
  detail: 'Takes effect next turn.',
});

/** Which way the unit may be told to switch its stealth armor now, if any. */
export function stealthArmorOrderFor(
  session: IGameSession | null,
  unitId: string | null,
): 'on' | 'off' | undefined {
  if (!session || !unitId || !mayOrderStealthArmorSwitch(session, unitId))
    return undefined;
  return orderedStealthArmorOn(session.currentState.units[unitId])
    ? 'off'
    : 'on';
}

/** The boosters the unit may be told to arm now. */
export function boosterOrdersFor(
  session: IGameSession,
  unitId: string | null,
): readonly MovementEnhancementActivationKind[] {
  return (['MASC', 'Supercharger'] as const).filter((enhancement) =>
    mayOrderMovementEnhancement(session, unitId, enhancement),
  );
}
