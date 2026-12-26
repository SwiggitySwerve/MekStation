import React, { useId } from 'react';

import { attackTypeLabel } from '@/components/gameplay/PhysicalAttackPanel.helpers';
import {
  advanceLabel,
  attackPassReason,
  EARLY_MELEE_GUIDANCE,
  SHOTS_LOCK_GUIDANCE,
} from '@/components/gameplay/turnSequence/turnPresentation';
import { InitiativeDecision } from '@/components/gameplay/turnSequence/TurnReadout';
import { Button, disabledButtonClasses } from '@/components/ui/Button';
import {
  hasPhysicalOrders,
  legalPhysicalOptions,
  physicalOptionsByTarget,
} from '@/lib/battle-session/planning/physicalAttackOptions';
import {
  ALL_AVAILABLE_WEAPONS,
  declareAttackIntent,
  declarePhysicalIntent,
  ejectIntent,
  endPhaseIntent,
  passActivationIntent,
} from '@/lib/multiplayer/gameIntentMap';
import {
  GamePhase,
  GameStatus,
  type GameSide,
  type IUnitToken,
} from '@/types/gameplay';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import { hasEjectionSystem } from '@/utils/gameplay/ejection';
import { nativeDamageTargetBlockedReason } from '@/utils/gameplay/nativeDamageTarget';
import { isEarlyPhysical } from '@/utils/gameplay/physicalTiming';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';
import { visibleUnitIds } from '@/utils/gameplay/viewerTokenVisibility';

import type { IActionControlContext } from './NetworkedGameSurface.actionContext';

import { ConfirmedOrder } from './NetworkedConfirmedOrder';
import {
  MoveOrder,
  PhoneLabel,
  type IMoveDraftControl,
} from './NetworkedMoveOrder';
import { OrderSelect } from './NetworkedOrderSelect';
import { UnitSystemOrders } from './NetworkedUnitSystemOrders';

export type { IMoveDraftControl } from './NetworkedMoveOrder';

const hint = 'text-text-theme-secondary text-sm';
const ejectTrigger = `min-h-11 rounded-lg px-3 text-sm font-medium text-text-theme-secondary hover:bg-surface-raised/50 hover:text-text-theme-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-theme-primary ${disabledButtonClasses}`;

interface IOrdersProps {
  readonly context: IActionControlContext;
  readonly viewer: GameSide | null;
  readonly tokens: readonly IUnitToken[];
  readonly onTargetChange?: (unitId: string | null) => void;
  readonly moveDraft?: IMoveDraftControl;
  /**
   * Edge-to-edge match: Eject lives in the match menu (see `EjectOrder`),
   * and the shorter shots label relies on the phase text for timing.
   */
  readonly immersive?: boolean;
}

export function NetworkedTurnOrders({
  context,
  viewer,
  tokens,
  onTargetChange,
  moveDraft,
  immersive = false,
}: IOrdersProps): React.ReactElement | null {
  const {
    session,
    authorPeerId,
    onSendIntent,
    selectedUnitId: id,
    canAdvancePhase,
    enabled,
    describedBy,
  } = context;
  const state = session.currentState;
  if (state.status !== GameStatus.Active || !viewer) return null;
  const winner = pendingInitiativeWinner(session);
  if (winner)
    return (
      <InitiativeDecision
        turn={state.turn}
        events={session.events}
        winner={winner}
        viewer={viewer}
        busy={!canAdvancePhase}
        describedBy={describedBy}
        onChoose={(side) => onSendIntent(endPhaseIntent(authorPeerId, side))}
      />
    );
  const earlyMelee = isEarlyPhysical(state) && (
    <span className={hint}>{EARLY_MELEE_GUIDANCE}</span>
  );
  if (!id)
    return (
      <>
        {earlyMelee}
        <Button
          type="button"
          data-testid="advance-phase-button"
          aria-describedby={describedBy}
          disabled={!canAdvancePhase}
          onClick={() => onSendIntent(endPhaseIntent(authorPeerId))}
        >
          {advanceLabel(state)}
        </Button>
      </>
    );
  const actor = state.units[id];
  if (!actor || actor.side !== viewer) return null;
  const passReason = attackPassReason(state, id, viewer);
  return (
    <>
      <strong
        data-testid="networked-actor"
        className="text-text-theme-primary basis-full truncate text-sm sm:basis-auto"
      >
        {unitName(session, id)}
      </strong>
      {passReason ? (
        <span className={hint}>{passReason}</span>
      ) : state.phase === GamePhase.Movement ? (
        <MoveOrder key={id} context={context} id={id} draft={moveDraft} />
      ) : (
        <AttackOrder
          context={context}
          id={id}
          tokens={tokens}
          onTargetChange={onTargetChange}
          immersive={immersive}
        />
      )}
      {!passReason && earlyMelee}
      <UnitSystemOrders context={context} id={id} />
      {/* The flight orders carry their own pass, "Fly Straight On". */}
      {!(state.phase === GamePhase.Movement && isInFlight(actor)) && (
        <Button
          type="button"
          size="sm"
          aria-label="Pass Activation"
          aria-describedby={describedBy}
          disabled={!enabled}
          onClick={() => onSendIntent(passActivationIntent(authorPeerId, id))}
        >
          <PhoneLabel short="Pass" full="Pass Activation" />
        </Button>
      )}
      {!immersive && <EjectOrder context={context} id={id} />}
    </>
  );
}

/** The sequenced Eject: confirmed, and closed by any change of actor. */
export function EjectOrder({
  context,
  id,
  triggerClassName = ejectTrigger,
}: {
  readonly context: IActionControlContext;
  readonly id: string;
  readonly triggerClassName?: string;
}): React.ReactElement | null {
  const { session, authorPeerId, onSendIntent, enabled, describedBy } = context;
  if (!hasEjectionSystem(session.currentState.units[id])) return null;
  const label = `Eject ${unitName(session, id)}`;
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
      triggerClassName={triggerClassName}
      onConfirm={() => onSendIntent(ejectIntent(authorPeerId, { unitId: id }))}
    />
  );
}

/**
 * The enemy name alone reads best; a coordinate is added only when another
 * eligible target shares the name, so each option stays distinct.
 */
function targetOptionLabel(
  token: IUnitToken,
  targets: readonly IUnitToken[],
): string {
  const shared = targets.some(
    (t) => t.unitId !== token.unitId && t.name === token.name,
  );
  const { q, r } = token.position;
  return shared ? `${token.name} · ${q}, ${r}` : token.name;
}

function unitName(session: IActionControlContext['session'], id: string) {
  return session.units.find((u) => u.id === id)?.name ?? 'Active unit';
}

interface IActiveOrder {
  readonly id: string;
  readonly context: IActionControlContext;
}

function AttackOrder({
  id,
  context,
  tokens,
  onTargetChange,
  immersive,
}: IActiveOrder &
  Pick<
    IOrdersProps,
    'tokens' | 'onTargetChange' | 'immersive'
  >): React.ReactElement {
  const {
    session,
    targetUnitId,
    authorPeerId,
    onSendIntent,
    enabled,
    describedBy,
  } = context;
  const targetFieldId = useId();
  const state = session.currentState;
  const melee = state.phase === GamePhase.PhysicalAttack;
  const visible = visibleUnitIds(tokens);
  const options = hasPhysicalOrders(state.phase, state.units[id])
    ? physicalOptionsByTarget(
        session,
        new Map(
          session.units
            .filter((u) => u.tonnage !== undefined)
            .map((u) => [u.id, u.tonnage!]),
        ),
        id,
        createRecoveredGridFromSession(session),
        (unitId) => !visible.has(unitId),
      )
    : {};
  const targets = tokens.filter((token) => {
    const target = state.units[token.unitId];
    return (
      target &&
      visible.has(token.unitId) &&
      target.side !== state.units[id].side &&
      getUnitOperability(target).onField &&
      (melee
        ? legalPhysicalOptions(options[token.unitId]).length > 0
        : nativeDamageTargetBlockedReason(target) === undefined)
    );
  });
  const targetId = targets.find((t) => t.unitId === targetUnitId)?.unitId;
  if (!targets.length)
    return <span className={hint}>No eligible target. You can pass.</span>;
  return (
    <>
      <span
        data-testid="networked-target-input"
        className="flex max-w-full min-w-0 items-center gap-2"
      >
        <label
          htmlFor={targetFieldId}
          className="text-text-theme-secondary shrink-0 text-sm font-medium"
        >
          Target
        </label>
        <OrderSelect
          id={targetFieldId}
          wrapperClassName="min-w-0 max-w-full"
          className="max-w-full min-w-0"
          aria-describedby={describedBy}
          disabled={!enabled}
          value={targetId ?? ''}
          onChange={(e) => onTargetChange?.(e.currentTarget.value || null)}
        >
          <option value="">Choose target</option>
          {targets.map((t) => (
            <option
              key={t.unitId}
              value={t.unitId}
              title={`${t.name} at hex ${t.position.q}, ${t.position.r}`}
            >
              {targetOptionLabel(t, targets)}
            </option>
          ))}
        </OrderSelect>
      </span>
      {targetId &&
        legalPhysicalOptions(options[targetId]).map(({ attackType, limb }) => (
          <Button
            key={attackType + '-' + limb}
            type="button"
            aria-describedby={describedBy}
            disabled={!enabled}
            onClick={() =>
              onSendIntent(
                declarePhysicalIntent(authorPeerId, {
                  attackerId: id,
                  targetId,
                  attackType,
                  limb,
                }),
              )
            }
          >
            {attackTypeLabel(attackType, limb)}
          </Button>
        ))}
      {targetId && !melee && (
        <Button
          type="button"
          aria-describedby={describedBy}
          data-testid="declare-attack-button"
          aria-label={immersive ? 'Declare all available shots' : undefined}
          disabled={!enabled}
          onClick={() =>
            onSendIntent(
              declareAttackIntent(authorPeerId, {
                attackerId: id,
                targetId,
                weaponIds: [ALL_AVAILABLE_WEAPONS],
              }),
            )
          }
        >
          {immersive ? 'Declare all shots' : 'Declare all available shots'}
        </Button>
      )}
      {/* Immersive phase text already says when declared shots resolve. */}
      {targetId && !melee && !immersive && (
        <span className={hint}>{SHOTS_LOCK_GUIDANCE}</span>
      )}
    </>
  );
}
