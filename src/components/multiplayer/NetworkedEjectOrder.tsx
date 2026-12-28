import React from 'react';

import { buttonClasses } from '@/components/ui/Button';
import { ejectIntent } from '@/lib/multiplayer/gameIntentMap';
import { hasEjectionSystem } from '@/utils/gameplay/ejection';

import type { IActionControlContext } from './NetworkedGameSurface.actionContext';

import { ConfirmedOrder } from './NetworkedConfirmedOrder';

/** Eject: confirmed, and closed by any change of actor. */
export function EjectOrder({
  context,
  id,
}: {
  readonly context: IActionControlContext;
  readonly id: string;
}): React.ReactElement | null {
  const { session, authorPeerId, onSendIntent, enabled, describedBy } = context;
  if (!hasEjectionSystem(session.currentState.units[id])) return null;
  const name = session.units.find((unit) => unit.id === id)?.name;
  const label = `Eject ${name ?? 'Active unit'}`;
  return (
    <ConfirmedOrder
      testId="eject-button"
      label={label}
      enabled={enabled}
      describedBy={describedBy}
      authorityKey={session.id + ':' + id}
      title={`${label}?`}
      body="The pilot abandons this unit for the rest of the battle. This cannot be undone."
      confirmLabel="Eject pilot"
      triggerClassName={buttonClasses('danger')}
      onConfirm={() => onSendIntent(ejectIntent(authorPeerId, { unitId: id }))}
    />
  );
}
