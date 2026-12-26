import type {
  ITacticalCommand,
  ITacticalCommandContext,
} from '@/types/gameplay';

import {
  CONVERSION_MODE_LABELS,
  movementStateChange,
  movementStateRefusal,
} from '@/lib/battle-session/planning/movementStateOrders';
import { GamePhase, type MovementStateOrder } from '@/types/gameplay';

type OrderEntry = readonly [
  id: string,
  label: string,
  order: MovementStateOrder,
];

const conversion = (mode: keyof typeof CONVERSION_MODE_LABELS): OrderEntry => [
  `movement.convert.${mode}`,
  CONVERSION_MODE_LABELS[mode],
  `${mode}-mode`,
];

const CONVERSIONS = {
  lam: (['mek', 'airmek', 'fighter'] as const).map(conversion),
  quadvee: (['mek', 'vehicle'] as const).map(conversion),
};

/** Flight of a LandAirMech is not in the app (docs/OPEN-WORK.md). */
export const FIGHTER_MODE_NOTE = 'Only taxis: it cannot take off yet';

/**
 * The commands that change the unit's mode. The local battle
 * records the change at once; with `hosted` the order goes to the server,
 * which works out the change itself.
 */
export function buildMovementStateOrderCommands(
  unit: ITacticalCommandContext | undefined,
  hosted = false,
): readonly ITacticalCommand[] {
  const kind = unit?.movementCapability?.unitHeightProfile?.kind;
  const entries = kind === 'lam' || kind === 'quadvee' ? CONVERSIONS[kind] : [];
  return entries.map(([id, label, order]) => ({
    id,
    category: 'movement',
    label,
    ...(order === 'fighter-mode' ? { note: FIGHTER_MODE_NOTE } : {}),
    phaseConstraints: [GamePhase.Movement],
    requiresConfirmation: false,
    undoable: true,
    availability(ctx) {
      const reason = movementStateRefusal(ctx, order);
      return reason ? { available: false, reason } : { available: true };
    },
    commit: (ctx) =>
      hosted
        ? { actionId: 'unit-order', payload: { order } }
        : {
            actionId: 'runtime-movement-state',
            payload: movementStateChange(ctx, order),
          },
  }));
}
