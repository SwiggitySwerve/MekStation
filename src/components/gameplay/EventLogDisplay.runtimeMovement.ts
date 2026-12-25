import type {
  IGameEvent,
  IRuntimeMovementStateChangedPayload,
} from '@/types/gameplay';

import { CONVERSION_MODE_LABELS } from '@/lib/battle-session/planning/movementStateOrders';

export function formatRuntimeMovementStateChangedEvent(event: IGameEvent): {
  readonly text: string;
  readonly unitId?: string;
} {
  const payload = event.payload as IRuntimeMovementStateChangedPayload;
  if (payload.source === 'automatic_wige_landing') {
    return {
      text: 'Automatic WiGE landing',
      unitId: payload.unitId,
    };
  }

  // A QuadVee that fell while it changed (`cancelConversion`).
  if (payload.source === 'rules_correction') {
    return { text: 'The fall stops its conversion', unitId: payload.unitId };
  }

  if (payload.lamAirMekLandingControlRequired === undefined) {
    return { text: changeText(payload), unitId: payload.unitId };
  }

  const reason =
    payload.lamAirMekLandingControlReason ?? 'Check not required for landing';
  if (!payload.lamAirMekLandingControlRequired) {
    return {
      text: `AirMek landing control: ${reason}`,
      unitId: payload.unitId,
    };
  }

  const modifier = payload.lamAirMekLandingControlModifier ?? 0;
  const modifierText = modifier > 0 ? ` (+${modifier})` : '';
  const details = [
    reason,
    ...(payload.lamAirMekLandingControlModifierDetails ?? []),
  ].join('; ');
  return {
    text: `AirMek landing control: roll required${modifierText} (${details})`,
    unitId: payload.unitId,
  };
}

/** What the unit did, by the change it recorded. */
function changeText(payload: IRuntimeMovementStateChangedPayload): string {
  const altitude =
    payload.vehicleAltitude ??
    payload.protoAltitude ??
    payload.lamAirMekAltitude;
  if (payload.source === 'altitude_control_action' && altitude !== undefined)
    return `Now at altitude ${altitude}`;
  const mode = payload.conversionMode;
  if (typeof mode === 'string' && mode in CONVERSION_MODE_LABELS)
    return `Converts to ${CONVERSION_MODE_LABELS[mode as keyof typeof CONVERSION_MODE_LABELS]}`;
  if (payload.source === 'infantry_mount_action')
    return payload.infantryMounted === false ? 'Dismounts' : 'Mounts';
  return 'Changes how it moves';
}
