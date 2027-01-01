/**
 * Project a sequenced server battle into the same board as a
 * local skirmish. The caller owns authority, the seat and the visible log.
 */
import React, { useCallback, useMemo } from 'react';

import type { ISoloCombatProfile } from '@/lib/battle-session/soloRoster';
import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';
import type {
  CommandAvailability,
  IGameSession,
  IMovementCapability,
  IRuntimeMovementStateChangedPayload,
} from '@/types/gameplay';
import type { IGameplaySessionPort } from '@/types/gameplay/GameplaySessionPort';

import {
  hasPendingActivation,
  projectActiveUnitId,
} from '@/hooks/gameplay/phaseQueueProjection';
import { activeSideFromSession } from '@/lib/multiplayer/turnOwnership';
import { BattleDraftContext } from '@/stores/useGameplayStore';
import { deriveSupplementalDisplayData } from '@/stores/useGameplayStore.session';
import {
  GamePhase,
  GameSide,
  GameStatus,
  isHexCoordinate,
  MOVEMENT_STATE_ORDERS,
  UNIT_ORDERS,
} from '@/types/gameplay';
import { projectAdaptedUnits } from '@/utils/gameplay/adaptedUnitProjection';
import { weaponsNow } from '@/utils/gameplay/aerospace/podWeapons';
import { orderedAltitudeDirection } from '@/utils/gameplay/movement/altitudeOrder';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { orderedStealthArmorOn } from '@/utils/gameplay/stealthArmorSwitch';
import { unitsPresent } from '@/utils/gameplay/transport/passengers';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import {
  buildViewerVisibility,
  isUnitHiddenFromViewer,
} from '@/utils/gameplay/viewerVisibility';

import type { IServerBattleControls } from '../GameplayLayout.types';
import type { IFreeOrder } from './useFreeOrder';

import { useGameMovementPlanning } from '../battleMovement/useGameMovementPlanning';
import { GameplayLayout } from '../GameplayLayout';
import { lobbyPilotNames } from '../pilotDisplayName';
import { playerPhaseAction } from '../turnSequence/turnPresentation';
import { useServerMelee } from './useServerMelee';
import { serverOrderKey, useServerOrders } from './useServerOrders';

export interface IServerBattleProps {
  readonly session: IGameSession;
  readonly playerSide: GameSide;
  readonly activeUnitId: string | null;
  /** Undefined while the designs are still being read. */
  readonly playerAdapted?: readonly ISoloCombatProfile[];
  readonly movementCapabilities?: ReadonlyMap<string, IMovementCapability>;
  readonly gate: CommandAvailability;
  readonly commandedBy?: IServerBattleControls['commandedBy'];
  readonly sideNames?: IServerBattleControls['sideNames'];
  readonly result?: IServerBattleControls['result'];
  readonly opponentName?: IServerBattleControls['opponentName'];
  /**
   * The player picks the unit, in a hosted match from before units took turns.
   * `activeUnitId` is then their pick.
   */
  readonly freeOrder?: IFreeOrder;
  readonly onOrder: (order: CampaignAction) => void;
  readonly onOpponent?: () => void;
  readonly mode: IServerBattleControls['mode'];
  readonly viewerId?: string;
  readonly paused?: boolean;
  readonly answering?: boolean;
  readonly wentBackTo?: IServerBattleControls['wentBackTo'];
  /** Set for somebody who only watches: shown instead of the orders. */
  readonly watching?: React.ReactNode;
  readonly detailsAction?: React.ReactNode;
  readonly details: React.ReactNode;
  readonly notice?: React.ReactNode;
}
export function ServerBattle(props: IServerBattleProps): React.ReactElement {
  const { session, activeUnitId, playerSide, gate, onOrder, commandedBy } =
    props;
  const { freeOrder } = props;
  const watching = Boolean(props.watching);
  // A teammate's unit takes no orders here, like an opposing one.
  const waitingFor = activeUnitId
    ? props.commandedBy?.(activeUnitId)
    : undefined;
  const state = session.currentState;
  const winner = pendingInitiativeWinner(session);
  const active = state.status === GameStatus.Active;
  // There the end of the phase settles the units that still owe an order.
  const activationPending = freeOrder
    ? freeOrder.waiting
    : hasPendingActivation(session);
  const expected = freeOrder ? freeOrder.unitId : projectActiveUnitId(session);
  const inSync = expected === activeUnitId;
  const actor =
    active &&
    inSync &&
    !winner &&
    !watching &&
    !waitingFor &&
    activeUnitId &&
    state.units[activeUnitId]?.side === playerSide
      ? activeUnitId
      : null;
  const key = serverOrderKey(session, playerSide, activeUnitId);
  const send = useCallback(
    (order: CampaignAction) => {
      if (watching || !gate.available || !inSync || !active) return;
      if (order.kind === 'AdvancePhase') {
        if (
          activationPending ||
          (winner && winner !== playerSide) ||
          Boolean(winner) !== (order.firstMover !== undefined)
        )
          return;
      } else if (
        order.kind === 'ChooseC3Network' ||
        order.kind === 'ChooseArrivalHex'
      ) {
        // Not an activation: any unit of the player's own may be named, also one
        // still on its way.
        if (
          session.units.find(({ id }) => id === order.unitId)?.side !==
            playerSide ||
          commandedBy?.(order.unitId)
        )
          return;
      } else if (
        order.kind === 'Concede' ||
        order.kind === 'DeclareResult' ||
        !actor ||
        ('attackerId' in order ? order.attackerId : order.unitId) !== actor
      )
        return;
      onOrder(order);
    },
    [
      watching,
      gate.available,
      inSync,
      active,
      winner,
      actor,
      activationPending,
      playerSide,
      onOrder,
      session,
      commandedBy,
    ],
  );
  const { playerAdapted } = props;
  // Only this player's own catalog loadouts are known to the screen.
  const { units } = session.currentState;
  const grid = useMemo(
    () => createRecoveredGridFromSession(session),
    [session],
  );
  const weaponsOf = useCallback(
    (id: string) => {
      const own = playerAdapted?.find((unit) => unit.id === id);
      return own ? weaponsNow(own.weapons, units[id], grid) : [];
    },
    [playerAdapted, units, grid],
  );
  const tonnageOf = useCallback(
    (id: string) => playerAdapted?.find((unit) => unit.id === id)?.tonnage,
    [playerAdapted],
  );
  const store = useServerOrders(
    session,
    actor,
    key,
    send,
    weaponsOf,
    tonnageOf,
    freeOrder?.setAside,
  );
  return (
    <BattleDraftContext.Provider value={store}>
      <ProjectedBattle
        {...props}
        orderKey={key}
        actor={actor}
        activationPending={activationPending}
        waitingFor={waitingFor}
        inSync={inSync}
        send={send}
        focus={store.getState().focusAttackTarget}
      />
    </BattleDraftContext.Provider>
  );
}

function ProjectedBattle({
  session,
  playerSide,
  playerAdapted,
  gate,
  waitingFor,
  commandedBy,
  sideNames,
  result,
  opponentName: soleOpponent,
  viewerId,
  mode,
  paused,
  answering,
  wentBackTo,
  watching,
  detailsAction,
  details,
  notice,
  activationPending,
  onOpponent,
  actor,
  inSync,
  focus,
  send,
  movementCapabilities,
  orderKey,
  freeOrder,
}: IServerBattleProps & {
  readonly orderKey: string;
  readonly activationPending: boolean;
  readonly actor: string | null;
  readonly waitingFor: string | undefined;
  readonly inSync: boolean;
  readonly focus: (id: string | null) => void;
  readonly send: IServerBattleProps['onOrder'];
}) {
  const state = session.currentState;
  const { source, display, tonnage, viewer } = useMemo(() => {
    // Catalog data belongs only to the seated side. Do not project a
    // remembered opposing loadout when seats change during reconnection.
    const present = unitsPresent(state);
    const own = (playerAdapted ?? []).filter(
      (u) => present[u.id]?.side === playerSide,
    );
    const grid = createRecoveredGridFromSession(session);
    const mounts = new Map(
      own.map((u) => [u.id, weaponsNow(u.weapons, state.units[u.id], grid)]),
    );
    const { movementByUnit, tonnageByUnit } = projectAdaptedUnits(own);
    const read: IGameplaySessionPort = {
      getGrid: () => grid,
      getSession: () => session,
      getState: () => state,
      getMovementCapability: (id) =>
        present[id]?.side === playerSide
          ? (movementByUnit.get(id) ?? movementCapabilities?.get(id) ?? null)
          : null,
      isGameOver: () => state.status === GameStatus.Completed,
      getResult: () => null,
    };
    return {
      source: read,
      display: deriveSupplementalDisplayData({
        getSession: read.getSession,
        getUnitWeapons: (id) => mounts.get(id) ?? [],
        hasUnitWeaponRoster: (id) => mounts.has(id),
      }),
      tonnage: tonnageByUnit,
      viewer: buildViewerVisibility(session, grid, playerSide),
    };
  }, [session, state, playerAdapted, playerSide, movementCapabilities]);
  const movement = useGameMovementPlanning({
    session,
    interactiveSession: source,
    selectedUnitId: actor,
    phase: state.phase,
    playerSide,
    handleInteractiveHexClick: () => {},
  });
  const chooseTarget = (id: string | null) => {
    if (id && freeOrder?.open.includes(id)) {
      freeOrder.choose(id);
      return;
    }
    if (
      !actor ||
      !gate.available ||
      !id ||
      !state.units[id] ||
      state.units[id].side === playerSide ||
      state.units[id].destroyed ||
      isUnitHiddenFromViewer(viewer, id)
    )
      return;
    if (state.phase === GamePhase.WeaponAttack) focus(id);
  };
  const opponent = activationPending && !actor;
  const winner = pendingInitiativeWinner(session);
  const active = state.status === GameStatus.Active;
  const allowed = active && gate.available && inSync;
  const waiting = opponent && !onOpponent;
  // The visible label, tooltip and spoken announcement use the same public
  // name. A fogged turn may name the side without identifying its unit.
  const activeSide =
    waiting && !waitingFor && !soleOpponent && sideNames
      ? activeSideFromSession(session)
      : null;
  const opponentName =
    soleOpponent ??
    (activeSide && activeSide !== playerSide
      ? sideNames?.[activeSide]
      : undefined);
  const phaseEnd = playerPhaseAction(state);
  const advance =
    !active || actor || winner || watching
      ? undefined
      : {
          label: opponent
            ? onOpponent
              ? 'Resolve Enemy Activation'
              : `Waiting for ${waitingFor ?? opponentName ?? 'opponent'}`
            : phaseEnd.label,
          icon: opponent ? ('play' as const) : phaseEnd.icon,
          waiting,
          disabled: !allowed || waiting,
          disabledReason: gate.available ? undefined : gate.reason,
          onAdvance: () => {
            if (!allowed) return;
            if (opponent) onOpponent?.();
            else send({ kind: 'AdvancePhase' });
          },
        };
  const known =
    !actor ||
    (state.phase === GamePhase.Movement
      ? movement.capability
      : display.unitWeapons[actor]);
  const missingProfile = known
    ? undefined
    : playerAdapted
      ? 'unavailable'
      : 'loading';
  const melee = useServerMelee({
    key: orderKey,
    session,
    actor: missingProfile ? null : actor,
    available: allowed,
    isHidden: (id) => isUnitHiddenFromViewer(viewer, id),
    tonnageByUnit: tonnage,
    weapons: actor ? display.unitWeapons[actor] : undefined,
    attackerJumpMP: actor
      ? source.getMovementCapability(actor)?.jumpMP
      : undefined,
    send,
  });
  return (
    <GameplayLayout
      session={session}
      playerSide={playerSide}
      serverBattle={{
        mode,
        viewerId,
        commandedBy,
        sideNames,
        result,
        opponentName,
        paused,
        answering,
        watching,
        detailsAction,
        wentBackTo,
        source,
        details,
        detailsLabel: mode === 'hosted' ? 'Match Details' : 'Campaign',
        notice,
        advance,
        missingProfile,
        freeOrder:
          freeOrder && !freeOrder.waiting
            ? {
                unitId: freeOrder.unitId,
                open: gate.available ? freeOrder.open : [],
                endPhase: {
                  ...phaseEnd,
                  run: () => send({ kind: 'AdvancePhase' }),
                },
              }
            : undefined,
        tonnageByUnit: tonnage,
        onOpponent,
        melee,
      }}
      physicalAttackIntent={melee?.intent}
      isPlayerTurn={
        active && !watching && !opponent && (!winner || winner === playerSide)
      }
      shellMode={watching ? 'spectator' : undefined}
      commandGate={gate}
      selectedUnitId={actor}
      onUnitSelect={chooseTarget}
      onAction={(id, payload) => {
        if (id === 'pass-activation' && actor && payload?.unitId === actor)
          send({ kind: 'Pass', unitId: actor });
        if (
          id === 'choose-order' &&
          (payload?.firstMover === GameSide.Player ||
            payload?.firstMover === GameSide.Opponent)
        )
          send({ kind: 'AdvancePhase', firstMover: payload.firstMover });
        if (
          id === 'request-spot' &&
          actor &&
          typeof payload?.targetUnitId === 'string'
        )
          send({
            kind: 'RequestSpot',
            unitId: actor,
            targetId: payload.targetUnitId,
          });
        if (id === 'clear-turret-jam' && actor)
          send({ kind: 'ClearTurretJam', unitId: actor });
        if (
          id === 'clear-weapon-jam' &&
          actor &&
          typeof payload?.weaponId === 'string'
        )
          send({
            kind: 'ClearWeaponJam',
            unitId: actor,
            weaponId: payload.weaponId,
          });
        // The server is told the direction, never an altitude or a cost.
        if (id === 'runtime-movement-state' && actor) {
          const direction = orderedAltitudeDirection(
            state.units[actor],
            payload as Omit<IRuntimeMovementStateChangedPayload, 'unitId'>,
          );
          if (direction)
            send({ kind: 'ChangeAltitude', unitId: actor, direction });
        }
        if (id === 'activate-masc' && actor)
          send({
            kind: 'ActivateMovementEnhancement',
            unitId: actor,
            enhancement: 'MASC',
          });
        if (id === 'activate-supercharger' && actor)
          send({
            kind: 'ActivateMovementEnhancement',
            unitId: actor,
            enhancement: 'Supercharger',
          });
        if (
          id === 'switch-equipment' &&
          actor &&
          typeof payload?.on === 'boolean'
        )
          send({
            kind: 'SwitchEquipment',
            unitId: actor,
            on: payload.on,
            ...(typeof payload.weaponId === 'string'
              ? { weaponId: payload.weaponId }
              : {}),
          });
        const order = [...UNIT_ORDERS, ...MOVEMENT_STATE_ORDERS].find(
          (each) => each === payload?.order,
        );
        if (
          id === 'choose-c3-network' &&
          typeof payload?.unitId === 'string' &&
          (typeof payload.peerId === 'string' || payload.peerId === null)
        )
          send({
            kind: 'ChooseC3Network',
            unitId: payload.unitId,
            peerId: payload.peerId,
          });
        if (
          id === 'choose-arrival-hex' &&
          typeof payload?.unitId === 'string' &&
          (payload.hex === null || isHexCoordinate(payload.hex))
        )
          send({
            kind: 'ChooseArrivalHex',
            unitId: payload.unitId,
            hex: payload.hex,
          });
        if (id === 'enter-tunnel' && actor && isHexCoordinate(payload?.hex))
          send({ kind: 'EnterTunnel', unitId: actor, exit: payload.hex });
        if (id === 'unit-order' && actor && order)
          send({
            kind: 'UnitOrder',
            unitId: actor,
            order,
            ...(typeof payload?.troopers === 'number' && {
              troopers: payload.troopers,
            }),
          });
        if (id === 'switch-stealth-armor' && actor)
          send({
            kind: 'SwitchStealthArmor',
            unitId: actor,
            on: !orderedStealthArmorOn(state.units[actor]),
          });
      }}
      {...display}
      {...(mode === 'hosted' && { pilotNames: lobbyPilotNames(session.units) })}
      unitTonnageFallback={Object.fromEntries(tonnage)}
      onHexClick={allowed ? movement.handleHexClick : undefined}
      resolveMovementHover={movement.resolveMovementHover}
      mpLegend={movement.mpLegend}
      onMovementModeSelect={movement.handleMovementModeSelect}
      intentComposer={{
        composerActive: movement.composerActive,
        budgetOptions: movement.budgetOptions,
        composedLegs: movement.composedLegs,
        lastWaypointHex: movement.lastWaypointHex,
        finalFacing: movement.finalFacing,
        onPopLastWaypoint: movement.handleWaypointBackspace,
        onFacingSelect: movement.handleFacingSelect,
        steps: movement.steps,
      }}
    />
  );
}
