/**
 * Which C3 master or network the unit joins, or none. It shows only for a unit
 * whose side may still choose, and offers only what the engine accepts
 * (`c3Network/order`). A company is named by its head and lists its members.
 */
import React from 'react';

import type {
  GameSide,
  IGameSession,
  TacticalActionHandler,
} from '@/types/gameplay';

import { c3NetworkChoices } from '@/utils/gameplay/c3Network/order';
import {
  c3CompanyHead,
  c3MasterOf,
  getUnitNetwork,
} from '@/utils/gameplay/c3Network/state';

import { BattleSelect } from './compactBattle/BattleFields';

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
  const hintId = React.useId();
  if (session.currentState.units[unitId]?.side !== playerSide) return null;
  const choices = c3NetworkChoices(session, unitId);
  if (choices.length === 0) return null;
  const name = (id: string) =>
    session.units.find((unit) => unit.id === id)?.name ?? id;
  const names = (ids: readonly string[]) => ids.map(name).join(', ');
  // What the unit is joined to: its company, and whose lance within it, or
  // else the units of its network.
  const describe = (
    link: string,
    members: readonly string[],
    headId: string | undefined,
    peerId: string | null | undefined,
  ) => {
    if (headId === undefined) return `${link} ${names(members)}`;
    const lance =
      peerId && peerId !== headId ? `, in ${name(peerId)}'s lance` : '';
    const others = members.filter((id) => id !== headId);
    const company = `Company of ${name(headId)}${lance}`;
    return others.length ? `${company}: ${names(others)}` : company;
  };
  const network = getUnitNetwork(
    session.currentState.c3Network ?? { networks: [] },
    unitId,
  );
  const self = network?.members.find((member) => member.entityId === unitId);
  const current =
    network && self
      ? describe(
          'Linked to',
          network.members.flatMap((member) =>
            member === self ? [] : [member.entityId],
          ),
          c3CompanyHead(network),
          c3MasterOf(network, self)?.entityId,
        )
      : 'None';
  return (
    <div
      className="px-3 pt-3 pb-2"
      data-unit-order=""
      data-testid="c3-network-order"
    >
      <BattleSelect
        label="C3 Network"
        aria-describedby={hintId}
        value=""
        disabled={disabled}
        options={[
          { value: '', label: current },
          ...choices.map((choice, index) => ({
            value: String(index),
            label:
              choice.peerId === null
                ? 'None'
                : describe(
                    'Link to',
                    choice.members,
                    choice.headId,
                    choice.peerId,
                  ),
          })),
        ]}
        onChange={(event) => {
          const choice = choices[Number(event.target.value)];
          if (choice)
            onAction('choose-c3-network', { unitId, peerId: choice.peerId });
        }}
      />
      <p className="text-xs" id={hintId}>
        Can be changed until your side moves.
      </p>
    </div>
  );
}
