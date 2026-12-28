/** Local drafts for a single, server-owned activation. No engine or session
 * is installed in the store. Only an accepted server update advances play.
 */
import { useLayoutEffect, useState } from 'react';

import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';
import type { GameSide, IGameSession } from '@/types/gameplay';
import type { ExtraMoveOrder } from '@/types/gameplay/CargoOrder';

import {
  INITIAL_ATTACK_INTENT_STATE,
  selectVolleyGroups,
} from '@/lib/battle-session/planning/attackIntent';
import {
  intentToMovementDeclaration,
  moveWithOrder,
} from '@/lib/battle-session/planning/movementIntent';
import { createBattleDraft } from '@/stores/useGameplayStore';
import { GamePhase } from '@/types/gameplay';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

type BattleDraft = ReturnType<typeof createBattleDraft>;

/**
 * Names the one order a draft is for. A unit whose move was cut short is up
 * again in the same activation, having used more MP each time.
 */
export function serverOrderKey(
  session: IGameSession,
  playerSide: GameSide,
  activeUnitId: string | null,
): string {
  const { turn, phase, activationIndex, units } = session.currentState;
  return JSON.stringify([
    session.id,
    playerSide,
    turn,
    phase,
    activationIndex,
    activeUnitId,
    pendingInitiativeWinner(session),
    activeUnitId && units[activeUnitId]?.movingOnAfterFall?.mpSpent,
  ]);
}

/** The order as a message holds it. */
function extraOrder(order: ExtraMoveOrder | undefined) {
  return order && 'cargo' in order
    ? { cargo: { ...order.cargo, unitIds: [...order.cargo.unitIds] } }
    : order;
}

export function useServerOrders(
  session: IGameSession,
  actor: string | null,
  orderKey: string,
  send: (action: CampaignAction) => void,
  weaponsOf: ReturnType<BattleDraft['getState']>['hexAttackWeapons'],
  tonnageOf: ReturnType<BattleDraft['getState']>['hexAttackTonnage'],
  /** Stands in for Pass where the server knows none. */
  setAside?: (unitId: string) => void,
): BattleDraft {
  // A fresh store drops the previous unit's draft before a render, without
  // remounting the map or resetting the camera on every order.
  const [held, setHeld] = useState(() => ({
    orderKey,
    store: createBattleDraft(),
  }));
  let current = held;
  if (held.orderKey !== orderKey) {
    current = { orderKey, store: createBattleDraft() };
    setHeld(current);
  }
  const { store } = current;
  useLayoutEffect(() => {
    const state = session.currentState;
    const mover = actor ? state.units[actor] : undefined;
    const pass = () => {
      if (!actor) return;
      if (setAside) setAside(actor);
      else send({ kind: 'Pass', unitId: actor });
    };
    store.setState({
      commitComposedMovement: (draft, mode, order) => {
        if (!actor || !mover || state.phase !== GamePhase.Movement) return;
        const composed = intentToMovementDeclaration(
          draft,
          mode,
          mover.position,
          mover.facing,
          mover,
        );
        const move = order ? moveWithOrder(composed, mover, mode) : composed;
        if (!move) return;
        send({
          kind: 'Move',
          unitId: actor,
          to: move.destination,
          facing: move.facing,
          movementType: move.movementType,
          path: [...move.path],
          ...(move.backward ? { backward: true } : {}),
          ...(move.backwardHexes
            ? { backwardHexes: [...move.backwardHexes] }
            : {}),
          ...(move.stayProne ? { stayProne: true } : {}),
          ...(move.standUpMode ? { standUpMode: move.standUpMode } : {}),
          ...(move.hullDownEntryAttempt ? { hullDownEntryAttempt: true } : {}),
          ...(move.goProneAttempt ? { goProneAttempt: true } : {}),
          ...extraOrder(order),
        });
      },
      commitComposedVolley: () => {
        if (!actor || state.phase !== GamePhase.WeaponAttack) return;
        const intent = store.getState().attackIntent;
        const [primary, ...secondary] = selectVolleyGroups(intent).map(
          (group) => ({
            targetId: group.targetId,
            weaponIds: [...group.weaponIds],
            // An old battle takes a plain attack as its own board sent it.
            ...(state.sequencedTurns ||
            Object.keys(group.modesByWeaponId).length > 0
              ? { modesByWeaponId: { ...group.modesByWeaponId } }
              : {}),
            ...(group.aimedLocation && { aimedLocation: group.aimedLocation }),
            ...(group.aimedLocationsByWeaponId && {
              aimedLocationsByWeaponId: group.aimedLocationsByWeaponId,
            }),
            ...(group.calledShots && { calledShots: group.calledShots }),
          }),
        );
        if (!primary) return;
        send({
          kind: 'Attack',
          attackerId: actor,
          ...primary,
          ...(secondary.length ? { secondaryTargets: secondary } : {}),
          ...(intent.composedTwist !== null
            ? { secondaryFacing: intent.composedTwist }
            : {}),
          ...(intent.composedFrontTurret != null
            ? { frontTurretFacing: intent.composedFrontTurret }
            : {}),
        });
      },
      holdFire: pass,
      commitFlight: (unitId, orders) => {
        if (unitId !== actor || state.phase !== GamePhase.Movement) return;
        if (orders) send({ kind: 'Fly', unitId, orders });
        else pass();
      },
      commitAntiMekOrder: (targetId, attackType) => {
        if (!actor || state.phase !== GamePhase.WeaponAttack) return;
        send({ kind: 'Physical', attackerId: actor, targetId, attackType });
      },
      hexAttackWeapons: weaponsOf,
      hexAttackTonnage: tonnageOf,
      commitHexAttack: (order) => {
        if (!actor || state.phase !== GamePhase.WeaponAttack) return;
        send({
          kind: 'HexAttack',
          ...order,
          hex: { q: order.hex.q, r: order.hex.r },
          weaponIds: [...order.weaponIds],
        });
        // The next target of a unit that keeps firing starts a new draft.
        store.setState({ attackIntent: INITIAL_ATTACK_INTENT_STATE });
      },
      commitStrafe: ({ attackerId, hexes, weaponIds }) => {
        if (attackerId !== actor || state.phase !== GamePhase.WeaponAttack)
          return;
        send({
          kind: 'Strafe',
          attackerId,
          hexes: hexes.map(({ q, r }) => ({ q, r })),
          weaponIds: [...weaponIds],
        });
      },
      commitBombing: ({ attackerId, bombing, drops }) => {
        if (attackerId !== actor || state.phase !== GamePhase.WeaponAttack)
          return;
        send({
          kind: 'Bomb',
          attackerId,
          bombing,
          drops: drops.map(({ hex: { q, r }, he, cluster }) => ({
            hex: { q, r },
            he,
            cluster,
          })),
        });
      },
    });
  }, [store, session, actor, send, weaponsOf, tonnageOf, setAside]);
  return store;
}
