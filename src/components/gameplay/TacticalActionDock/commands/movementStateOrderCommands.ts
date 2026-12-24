import type {
  ITacticalCommand,
  ITacticalCommandContext,
} from '@/types/gameplay';

import {
  CONVERSION_MODE_LABELS,
  movementStateChange,
  movementStateRefusal,
} from '@/lib/battle-session/planning/movementStateOrders';
import { hasVehicleAltitudeControl } from '@/lib/battle-session/planning/runtimeAltitudeRules';
import { GamePhase, type MovementStateOrder } from '@/types/gameplay';

type OrderEntry = readonly [
  id: string,
  label: string,
  order: MovementStateOrder,
];

const ALTITUDE: readonly OrderEntry[] = [
  ['movement.altitudeUp', 'Climb', 'climb'],
  ['movement.altitudeDown', 'Descend', 'descend'],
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

/**
 * The commands that change the unit's mode or altitude. The local battle
 * records the change at once; with `hosted` the order goes to the server,
 * which works out the change itself.
 */
export function buildMovementStateOrderCommands(
  unit: ITacticalCommandContext | undefined,
  hosted = false,
): readonly ITacticalCommand[] {
  const kind = unit?.movementCapability?.unitHeightProfile?.kind;
  const entries = [
    ...(hasVehicleAltitudeControl(unit) ? ALTITUDE : []),
    ...(kind === 'lam' || kind === 'quadvee' ? CONVERSIONS[kind] : []),
  ];
  return entries.map(([id, label, order]) => ({
    id,
    category: 'movement',
    label,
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
