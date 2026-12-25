import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { ISoloCombatProfile } from '@/lib/battle-session/soloRoster';
import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';
import type { IGameSession, IHexCoordinate } from '@/types/gameplay';

import { Notice } from '@/components/ui';
import { hasPhysicalOrders } from '@/lib/battle-session/planning/physicalAttackOptions';
import { soloPlayerEvents } from '@/lib/battle-session/sealedChoices';
import { weaponOptions } from '@/lib/battle-session/soloBattleWeaponForecast';
import { projectSoloRoster } from '@/lib/battle-session/soloRoster';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { GamePhase, GameSide, GameStatus } from '@/types/gameplay';
import { shakeOffSwarmOffer } from '@/utils/gameplay/battlearmor/swarmShakeOff';
import { withPowerReverse } from '@/utils/gameplay/movement/backwardMove';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import {
  createRecoveredGridFromSession,
  hexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { scrollArrivalToTop } from '@/utils/scrollParent';

import { BattleEventAnnouncer } from '../BattleEventAnnouncer';
import { BattleMiniatures } from '../battleMiniatures/BattleMiniatures';
import { DeclareResultControl } from '../DeclareResultControl';
import { EventLogDisplay } from '../EventLogDisplay';
import { FlightOrders } from '../FlightOrders/FlightOrders';
import { draftedPath, unitToFly } from '../FlightOrders/flightOrders.model';
import { HexMapDisplay } from '../HexMapDisplay/HexMapDisplay';
/**
 * SoloBattleBoard — the human side of an active solo campaign battle.
 *
 * The board is presentational: it projects the server's session onto the
 * shared tactical map and planners, collects the player's choices, and
 * proposes CampaignActions through props. It never resolves an action,
 * drives an engine, fetches or navigates. The parent owns transport,
 * feedback, rules, outcomes and resume.
 */
import { physicalTargetHiddenPredicate } from '../PhysicalAttackPanel.visibility';
import { ServerBattle } from '../serverBattle/ServerBattle';
import { attackPassReason } from '../turnSequence/turnPresentation';
import { VolleyReview } from '../turnSequence/TurnReadout';
import {
  activationOwner,
  buildSoloTokens,
  CONCEDE_ACTION,
  enemyTargets,
  hexKey,
  legalPhysicalOptions,
  passAction,
  physicalOptionsByTarget,
  previewMoveOrder,
  publicEvents,
  reachableDestinations,
  unitNames,
} from './soloBattleBoard.model';
import {
  MovementControls,
  PhysicalControls,
  WeaponControls,
} from './SoloBattleControls';
import { PassActivationOnly } from './SoloBattleFormParts';
import {
  BattleMenu,
  BattleStatus,
  UnitInspector,
  UnitRoster,
} from './SoloBattlePanels';
import { SoloMovementOverlay } from './soloMovementOverlay';
import { SoloTurnPanel } from './SoloTurnPanel';
import { useSoloBattlePlan } from './useSoloBattlePlan';

export interface ISoloBattleBoardProps {
  readonly campaignControls?: React.ReactNode;
  readonly notice?: React.ReactNode;
  /** Server-authoritative session. Only an active battle renders. */
  readonly session: IGameSession;
  /** The player's adapted units: weapons and movement for the planners. */
  readonly playerAdapted: readonly ISoloCombatProfile[];
  /** Unit whose activation is pending, or null between activations. */
  readonly activeUnitId: string | null;
  /** True while the parent waits for the server. Disables proposals. */
  readonly busy: boolean;
  /** Propose one player action to the server. */
  readonly onAction: (action: CampaignAction) => void;
  /** Ask the server to resolve the pending enemy activation. */
  readonly onOpponent: () => void;
  /** Ask the server to finish the battle automatically. */
  readonly onSimulate: () => void;
}

/**
 * Launch and resume replace the desk inside Layout's scrolling <main>, so
 * the battle would open at the desk's scroll offset with its title and map
 * above the fold. Align the scroller once, when the board first appears;
 * actions, server replies and re-renders never move it, and focus stays
 * where it was.
 */
function useArrivalScroll() {
  const board = useRef<HTMLElement>(null);
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current || !board.current) return;
    arrived.current = true;
    scrollArrivalToTop(board.current);
  });
  return board;
}

export function SoloBattleBoard(
  props: ISoloBattleBoardProps,
): React.ReactElement | null {
  if (props.session.currentState.status !== GameStatus.Active) return null;
  return props.session.currentState.sequencedTurns ? (
    <LiveCampaignBattle {...props} />
  ) : (
    <LegacySoloBoard {...props} />
  );
}

function LiveCampaignBattle({
  session,
  activeUnitId,
  playerAdapted,
  busy,
  onAction,
  onOpponent,
  onSimulate,
  campaignControls,
  notice,
}: ISoloBattleBoardProps) {
  const board = useArrivalScroll();
  const visible = useMemo(() => {
    // The server already folded the visible log. Removing an order here
    // would leave its effects in currentState, so refuse a mismatched view.
    if (soloPlayerEvents(session).length !== session.events.length) return null;
    const { tonnageByUnit } = projectSoloRoster(playerAdapted);
    const names = unitNames(session, tonnageByUnit);
    return {
      ...session,
      units: session.units.map((unit) => ({
        ...unit,
        name: names[unit.id] ?? unit.name,
      })),
    };
  }, [session, playerAdapted]);
  if (!visible) {
    return (
      <Notice>
        This battle view is out of sync. Reload to get the latest orders.
      </Notice>
    );
  }
  return (
    <section
      ref={board}
      aria-label="Solo Battle"
      aria-busy={busy}
      data-testid="solo-battle-board"
      className="relative h-full min-h-0 w-full"
    >
      <ServerBattle
        session={visible}
        playerSide={GameSide.Player}
        playerAdapted={playerAdapted}
        activeUnitId={activeUnitId}
        gate={
          busy
            ? { available: false, reason: 'Waiting for the campaign.' }
            : { available: true }
        }
        onOrder={onAction}
        onOpponent={onOpponent}
        notice={notice}
        mode="campaign"
        details={
          <>
            <BattleMenu
              busy={busy}
              onConcede={() => onAction(CONCEDE_ACTION)}
              onSimulate={onSimulate}
            />
            <DeclareResultControl
              session={session}
              side={GameSide.Player}
              authority="alone"
              enabled={!busy}
              onDeclare={(winner) =>
                onAction({ kind: 'DeclareResult', winner })
              }
            />
            {campaignControls}
          </>
        }
      />
    </section>
  );
}

/** Older simultaneous-order saves still use their original phase workflow. */
function LegacySoloBoard({
  session,
  playerAdapted,
  activeUnitId,
  busy,
  onAction,
  onOpponent,
  onSimulate,
}: ISoloBattleBoardProps): React.ReactElement | null {
  const { phase, units, status } = session.currentState;
  const isActive = status === GameStatus.Active;
  const { playerIds, movementByUnit, tonnageByUnit, weaponNames } = useMemo(
    () => projectSoloRoster(playerAdapted),
    [playerAdapted],
  );
  const owner = activationOwner(session, playerIds, activeUnitId);
  const playerUnitId = owner === 'player' ? activeUnitId : null;
  const passReason = attackPassReason(
    session.currentState,
    playerUnitId,
    GameSide.Player,
  );
  const adapted = playerAdapted.find((unit) => unit.id === playerUnitId);
  const movement = playerUnitId ? movementByUnit.get(playerUnitId) : undefined;
  const attacker = playerUnitId ? units[playerUnitId] : undefined;
  const [plan, updatePlan] = useSoloBattlePlan(
    `${session.id}:${session.events.length}:${phase}:${activeUnitId ?? '-'}`,
  );
  const [inspected, setInspected] = useState<string | null>(null);
  const board = useArrivalScroll();

  // The board the server recorded, including terrain changes so far.
  const grid = useMemo(
    () => createRecoveredGridFromSession(session),
    [session],
  );
  const hexTerrain = useMemo(() => hexTerrainFromGrid(grid), [grid]);
  const names = useMemo(
    () => unitNames(session, tonnageByUnit),
    [session, tonnageByUnit],
  );
  const visibleEvents = useMemo(
    () => publicEvents(session, playerIds),
    [session, playerIds],
  );

  const destinations = useMemo(
    () =>
      isActive && playerUnitId && phase === GamePhase.Movement
        ? reachableDestinations(
            session,
            movementByUnit,
            playerUnitId,
            plan.movementType,
            grid,
            plan.backward,
          )
        : [],
    [
      isActive,
      playerUnitId,
      phase,
      session,
      movementByUnit,
      plan.movementType,
      plan.backward,
      grid,
    ],
  );
  /** Only the active local mover, and only while its orders are open. */
  const moverId =
    isActive &&
    playerUnitId &&
    phase === GamePhase.Movement &&
    !pendingInitiativeWinner(session)
      ? playerUnitId
      : null;
  // An aircraft in flight takes flight orders instead of a destination.
  const flier = unitToFly(session, moverId, GameSide.Player);
  const flightOrders = useGameplaySelector((state) => state.flightOrders);
  const setFlightOrders = useGameplaySelector((state) => state.setFlightOrders);
  // The draft belongs to one activation, like the rest of this board's plan.
  useEffect(
    () => () => setFlightOrders(null),
    [session.id, session.events.length, phase, activeUnitId, setFlightOrders],
  );
  const targets = useMemo(
    () =>
      isActive && playerUnitId && !passReason
        ? enemyTargets(session, playerUnitId, playerIds)
        : [],
    [isActive, playerUnitId, session, playerIds, passReason],
  );
  const physicalByTarget = useMemo(
    () =>
      isActive &&
      playerUnitId &&
      !passReason &&
      hasPhysicalOrders(phase, session.currentState.units[playerUnitId])
        ? physicalOptionsByTarget(
            session,
            tonnageByUnit,
            playerUnitId,
            grid,
            physicalTargetHiddenPredicate(session, grid),
            movement?.jumpMP,
          )
        : {},
    [
      isActive,
      playerUnitId,
      phase,
      session,
      tonnageByUnit,
      grid,
      passReason,
      movement,
    ],
  );
  const physicalTargets = targets.filter(
    (target) => legalPhysicalOptions(physicalByTarget[target.unitId]).length,
  );
  const weaponPhase = Boolean(
    isActive &&
    adapted &&
    attacker &&
    !passReason &&
    phase === GamePhase.WeaponAttack,
  );
  const weapons = useMemo(
    () =>
      weaponPhase && adapted
        ? weaponOptions(session, grid, adapted, plan.targetId, plan.weaponIds)
        : [],
    [weaponPhase, session, grid, adapted, plan.targetId, plan.weaponIds],
  );

  const aimWeapons = useCallback(
    (targetId: string) => {
      if (!weaponPhase || !adapted) return;
      const ready = weaponOptions(session, grid, adapted, targetId)
        .filter((weapon) => weapon.available)
        .map((weapon) => weapon.id);
      updatePlan({ targetId, weaponIds: ready });
    },
    [weaponPhase, session, grid, adapted, updatePlan],
  );
  const toggleWeapon = (weaponId: string) =>
    updatePlan({
      weaponIds: plan.weaponIds.includes(weaponId)
        ? plan.weaponIds.filter((id) => id !== weaponId)
        : [...plan.weaponIds, weaponId],
    });
  const aimPhysical = useCallback(
    (targetId: string) => updatePlan({ targetId, physicalKey: null }),
    [updatePlan],
  );

  const validTargetIds = new Set(
    (phase === GamePhase.WeaponAttack
      ? targets
      : phase === GamePhase.PhysicalAttack
        ? physicalTargets
        : []
    ).map((target) => target.unitId),
  );

  const handleHexClick = (hex: IHexCoordinate) => {
    if (busy || phase !== GamePhase.Movement || !playerUnitId) return;
    const key = hexKey(hex);
    if (destinations.some((candidate) => hexKey(candidate.hex) === key))
      updatePlan({ destination: key });
  };
  const handleTokenClick = (unitId: string) => {
    setInspected(unitId);
    // Its token covers the hex, which may still take the move.
    const position = units[unitId]?.position;
    if (position && unitId !== moverId) handleHexClick(position);
    if (busy || !playerUnitId || !validTargetIds.has(unitId)) return;
    if (phase === GamePhase.WeaponAttack) aimWeapons(unitId);
    if (phase === GamePhase.PhysicalAttack) aimPhysical(unitId);
  };

  if (!isActive) return null;

  const inspectedUnitId =
    (inspected && units[inspected] ? inspected : null) ??
    activeUnitId ??
    playerAdapted[0]?.id ??
    null;
  const destination = destinations.find(
    (hex) => hexKey(hex.hex) === plan.destination,
  );
  // The panel and the destination marker must agree on the price of the
  // complete order, including a final turn away from the direction of travel.
  const finalFacing = plan.facing ?? attacker?.facing;
  const order =
    moverId && destination && finalFacing !== undefined
      ? previewMoveOrder(
          session,
          movementByUnit,
          moverId,
          destination.hex,
          finalFacing,
          plan.movementType,
          grid,
          plan.backward,
        )
      : null;
  const tokens = buildSoloTokens(session, {
    playerIds,
    inspectedUnitId,
    activeUnitId,
    targetUnitId: plan.targetId,
    validTargetIds,
    playerTonnage: tonnageByUnit,
  });

  const flightPath = flier ? draftedPath(flier, grid, flightOrders) : undefined;
  const controls = (() => {
    if (!playerUnitId) return null;
    if (passReason)
      return (
        <>
          <p>{passReason}</p>
          <PassActivationOnly
            unitId={playerUnitId}
            busy={busy}
            onAction={onAction}
          />
        </>
      );
    if (flier)
      return (
        <FlightOrders
          key={flier.id}
          session={session}
          grid={grid}
          unitId={flier.id}
          disabled={busy}
          onCommit={(orders) =>
            onAction(
              orders
                ? { kind: 'Fly', unitId: flier.id, orders }
                : passAction(flier.id),
            )
          }
        />
      );
    if (phase === GamePhase.Movement && movement && attacker)
      return (
        <MovementControls
          movement={attacker ? withPowerReverse(attacker, movement) : movement}
          unit={attacker}
          movementType={plan.movementType}
          backward={plan.backward}
          onBackward={(backward) => updatePlan({ backward, destination: null })}
          destinations={destinations}
          chosen={destination}
          facing={finalFacing ?? attacker.facing}
          busy={busy}
          onMovementType={(movementType) =>
            updatePlan({ movementType, backward: false, destination: null })
          }
          onDestination={(key) => updatePlan({ destination: key })}
          onFacing={(facing) => updatePlan({ facing })}
          onAction={onAction}
          order={order}
          shakeOff={shakeOffSwarmOffer(
            session,
            attacker.id,
            resolveRuntimeMovementCapability(attacker, movement),
          )}
        />
      );
    if (phase === GamePhase.WeaponAttack)
      return (
        <WeaponControls
          unitId={playerUnitId}
          targets={targets}
          targetId={plan.targetId}
          declaring={session.currentState.sequencedTurns}
          weapons={weapons}
          weaponIds={plan.weaponIds}
          busy={busy}
          onTarget={aimWeapons}
          onToggleWeapon={toggleWeapon}
          antiMekOptions={physicalByTarget}
          onAction={onAction}
        />
      );
    if (phase === GamePhase.PhysicalAttack)
      return (
        <PhysicalControls
          unitId={playerUnitId}
          targets={physicalTargets}
          targetId={plan.targetId}
          options={legalPhysicalOptions(
            plan.targetId ? physicalByTarget[plan.targetId] : undefined,
          )}
          optionKey={plan.physicalKey}
          busy={busy}
          onTarget={aimPhysical}
          onOption={(physicalKey) => updatePlan({ physicalKey })}
          onAction={onAction}
        />
      );
    return (
      <PassActivationOnly
        unitId={playerUnitId}
        busy={busy}
        onAction={onAction}
      />
    );
  })();

  const surface = (
    <section
      ref={board}
      aria-label="Solo Battle"
      aria-busy={busy}
      data-testid="solo-battle-board"
      className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,24rem)] lg:items-start"
    >
      <div className="lg:col-span-2">
        <BattleStatus
          session={session}
          owner={owner}
          activeName={activeUnitId ? (names[activeUnitId] ?? null) : null}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="border-border-theme bg-surface-deep relative h-[56vh] min-h-[320px] overflow-hidden rounded-xl border lg:h-[calc(100dvh-20rem)] lg:min-h-[420px]">
          <HexMapDisplay
            edgeControls="wide"
            initialFiringArcs={false}
            draftFacing={order?.kind === 'accepted' ? finalFacing : undefined}
            projectionMode="tabletop"
            mapId={`solo-battle-${session.id}`}
            radius={session.config.mapRadius}
            tokens={tokens}
            events={visibleEvents}
            overlayChildren={
              <div
                data-map-fit-inset
                className="text-tactical-text-strong bg-tactical-surface/85 border-tactical-border absolute top-3 left-3 z-10 rounded-xl border shadow-lg backdrop-blur-sm"
              >
                <EventLogDisplay
                  key={session.id}
                  events={visibleEvents}
                  actorLookup={names}
                  floating
                  collapsed
                />
              </div>
            }
            svgOverlayChildren={
              <SoloMovementOverlay
                session={session}
                capabilities={movementByUnit}
                grid={grid}
                events={visibleEvents}
                tokens={tokens}
                moverId={flier ? null : moverId}
                previewPath={destination?.path}
                previewMode={plan.movementType}
                previewBackward={plan.backward}
              />
            }
            hexTerrain={hexTerrain}
            selectedHex={destination?.hex ?? null}
            movementRange={destinations}
            highlightPath={flightPath ?? destination?.path}
            targetUnitId={plan.targetId}
            friendlySide={GameSide.Player}
            objectives={session.currentState.objectives}
            mission={session.currentState.mission}
            optionalRules={session.config.optionalRules}
            onHexClick={handleHexClick}
            onTokenClick={handleTokenClick}
            className="h-full w-full"
          />
          <BattleEventAnnouncer
            sessionId={session.id}
            events={visibleEvents}
            tokens={tokens}
          />
        </div>
        <p className="text-text-theme-muted text-xs">
          {passReason
            ? 'Select a unit to inspect it.'
            : 'Click a highlighted hex to move or an enemy to aim. Every order is also available from the panel.'}
        </p>
      </div>
      {/* On desktop the orders rail scrolls within the map's height, so the
          status, map and current orders stay on one screen. Phones keep the
          single page scroll. */}
      <div className="flex min-w-0 flex-col gap-3 lg:max-h-[max(420px,calc(100dvh-20rem))] lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
        <VolleyReview
          state={session.currentState}
          events={visibleEvents}
          names={names}
          weaponNames={weaponNames}
        />
        <SoloTurnPanel
          session={session}
          visibleEvents={visibleEvents}
          owner={owner}
          busy={busy}
          onAction={onAction}
          onOpponent={onOpponent}
        >
          {controls}
        </SoloTurnPanel>
        <UnitRoster
          session={session}
          names={names}
          playerIds={playerIds}
          inspectedUnitId={inspectedUnitId}
          activeUnitId={activeUnitId}
          onInspect={setInspected}
        />
        {inspectedUnitId && (
          <UnitInspector
            session={session}
            names={names}
            unitId={inspectedUnitId}
            mine={playerIds.has(inspectedUnitId)}
            movement={movementByUnit.get(inspectedUnitId)}
          />
        )}
        <BattleMenu
          busy={busy}
          onConcede={() => onAction(CONCEDE_ACTION)}
          onSimulate={onSimulate}
        />
        <DeclareResultControl
          session={session}
          side={GameSide.Player}
          authority="alone"
          enabled={!busy}
          onDeclare={(winner) => onAction({ kind: 'DeclareResult', winner })}
        />
      </div>
    </section>
  );
  return (
    <BattleMiniatures
      key={session.id}
      tokens={tokens}
      roster={{
        units: session.units,
        playerSide: GameSide.Player,
        fogOfWar: session.config.fogOfWar === true,
        weapons: Object.fromEntries(
          playerAdapted.map((unit) => [unit.id, unit.weapons]),
        ),
        solo: { playerIds, tonnageByUnit },
        destroyedLocations: Object.fromEntries(
          [...playerIds]
            .map(
              (id) =>
                [
                  id,
                  session.currentState.units[id]?.destroyedLocations ?? [],
                ] as const,
            )
            .filter(([, locs]) => locs.length > 0),
        ),
      }}
    >
      {surface}
    </BattleMiniatures>
  );
}
