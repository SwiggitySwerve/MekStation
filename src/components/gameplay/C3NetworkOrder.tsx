/**
 * Which C3 master or network the unit joins, or none. It shows only for a unit
 * whose side may still choose, and offers only what the engine accepts
 * (`c3Network/order`).
 */
import React from 'react';

import type {
  GameSide,
  IGameSession,
  TacticalActionHandler,
} from '@/types/gameplay';

import { Select } from '@/components/ui/Input';
import { c3NetworkChoices } from '@/utils/gameplay/c3Network/order';
import { getUnitNetwork } from '@/utils/gameplay/c3Network/state';

export function C3NetworkOrder({
  session,
  unitId,
  playerSide,
  disabled,
  onAction,
}: {
  readonly session: IGameSession;
  readonly unitId: string;
  readonly playerSide: GameSide;
  readonly disabled: boolean;
  readonly onAction: TacticalActionHandler;
}): React.ReactElement | null {
  if (session.currentState.units[unitId]?.side !== playerSide) return null;
  const choices = c3NetworkChoices(session, unitId);
  if (choices.length === 0) return null;
  const names = (ids: readonly string[]) =>
    ids
      .map((id) => session.units.find((unit) => unit.id === id)?.name ?? id)
      .join(', ');
  const network = getUnitNetwork(
    session.currentState.c3Network ?? { networks: [] },
    unitId,
  );
  const linked = (network?.members ?? []).flatMap((member) =>
    member.entityId === unitId ? [] : [member.entityId],
  );
  return (
    <div className="px-3 pt-3 pb-2" data-testid="c3-network-order">
      <Select
        label="C3 Network"
        description="Can be changed until your side first moves."
        value=""
        disabled={disabled}
        options={[
          {
            value: '',
            label: linked.length ? `Linked to ${names(linked)}` : 'None',
          },
          ...choices.map((choice, index) => ({
            value: String(index),
            label:
              choice.peerId === null
                ? 'None'
                : `Link to ${names(choice.members)}`,
          })),
        ]}
        onChange={(event) => {
          const choice = choices[Number(event.target.value)];
          if (choice)
            onAction('choose-c3-network', { unitId, peerId: choice.peerId });
        }}
      />
    </div>
  );
}
