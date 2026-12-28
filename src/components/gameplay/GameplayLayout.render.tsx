import React from 'react';

import type { InteractivePhase } from '@/stores/useGameplayStore';
import type {
  GameSide,
  IGameEvent,
  IGameSession,
  IHexTerrain,
  IMovementRangeHex,
  IPilotSpaSummary,
  ITacticalCommandContext,
  IUnitToken,
  IWeaponStatus,
  TacticalActionHandler,
} from '@/types/gameplay';
import type {
  IGameplaySessionIntents,
  IGameplaySessionPort,
} from '@/types/gameplay/GameplaySessionPort';
import type {
  MapMovementKind,
  MapMovementPointLegendState,
} from '@/types/gameplay/MapMovementLegend';
import type { CommandAvailability } from '@/types/gameplay/TacticalCommandInterfaces';
import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';
import type { ITacticalMapProjectionFrame } from '@/utils/gameplay/tacticalMapProjection';

import { Notice } from '@/components/ui';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { heatToCome } from '@/utils/gameplay/heatToCome';
import { stayOrders } from '@/utils/gameplay/movement';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { IAttackComposerContext } from './AttackIntentComposer';
import type { IAutomaticSteps } from './automaticSteps/useAutomaticSteps';
import type { IFoggedContact } from './fogVisibility';
import type { GameplayLayoutControls } from './GameplayLayout.controls';
import type { SelectedUnitModel } from './GameplayLayout.selection';
import type { IntentComposerMapProps } from './GameplayLayout.types';
import type { MapInteractionState } from './HexMapDisplay/useMapInteraction';
import type { IMovementComposerContext } from './MovementIntentComposer';
import type { PhysicalAttackIntent } from './PhysicalAttackPanel';
import type {
  ICommandPreviewInputs,
  IGmTacticalInterventionSurface,
} from './TacticalActionDock';
import type { PhaseAdvanceControlProps } from './TacticalTurnRail';

import { useFindRows } from './battleLog/useFindRows';
import { BattleSidesProvider } from './battleSidesContext';
import { C3NetworkOrder } from './C3NetworkOrder';
import { PlayableBattle } from './compactBattle/PlayableBattle';
import { useBattleFullscreen } from './compactBattle/useBattleFullscreen';
import { ElectedSpottersProvider } from './ElectedSpotters';
import { unitToFly } from './FlightOrders/flightOrders.model';
import { GameplayActionDockSlot } from './GameplayLayout.actionDockSlot';
import { GameplayEventLogSlot } from './GameplayLayout.eventLogSlot';
import { GameplayMainContentArea } from './GameplayLayout.mainContent';
import { RecordSheetBody } from './GameplayLayout.sections';
import { viewerSideOf } from './GameplayLayout.types';
import { RecordSheetOrInspector } from './GameplayLayout.unitDetails';
import { TacticalTurnRail } from './TacticalTurnRail';
import { LocalTurnBar } from './turnSequence/LocalTurnBar';

type PhaseQueueProjection = React.ComponentProps<
  typeof TacticalTurnRail
>['projection'];

export interface IGameplayLayoutViewProps {
  readonly serverBattle?: import('./GameplayLayout.types').IServerBattleControls;
  /** Who commands a unit of this side that is not this player's to order. */
  readonly commandedBy: (unitId: string) => string | undefined;
  readonly compact: boolean;
  /** The measured size. `useBattlePanels` hands it on as `surface.phone`. */
  readonly phoneLayout?: boolean;
  readonly className: string;
  readonly planningPanel?: React.ReactNode;
  readonly session: IGameSession;
  readonly interactiveSession:
    | (IGameplaySessionPort & IGameplaySessionIntents)
    | undefined;
  readonly phaseQueueProjection: PhaseQueueProjection;
  readonly shellMode: ShellMode;
  readonly gmIntervention: IGmTacticalInterventionSurface | undefined;
  readonly commandGate: CommandAvailability | undefined;
  readonly localFogPlayerId: string;
  readonly playerSide: GameSide;
  readonly selectedUnitId: string | null;
  readonly onUnitSelect: (unitId: string | null) => void;
  /** Nothing reads this; `PlayableBattle` still hands it to the turn order. */
  readonly layout: { readonly eventLogCollapsed: boolean };
  readonly tokens: readonly IUnitToken[];
  readonly visibleEvents: readonly IGameEvent[];
  readonly movementEvents: readonly IGameEvent[];
  readonly eventActorLookup: Record<string, string>;
  readonly eventWeaponLookup: Record<string, string>;
  readonly selectedUnitModel: SelectedUnitModel;
  readonly fogContactFor: (unitId: string) => IFoggedContact | null;
  readonly isHiddenFromViewer: (unitId: string) => boolean;
  readonly hexTerrain: readonly IHexTerrain[];
  readonly tacticalProjectionFrame: ITacticalMapProjectionFrame;
  readonly movementRange: readonly IMovementRangeHex[];
  readonly activeTargetId: string | null;
  readonly unitWeapons: Record<string, readonly IWeaponStatus[]>;
  readonly selectedWeaponIds?: readonly string[];
  readonly highlightPath: readonly { readonly q: number; readonly r: number }[];
  readonly hoverMpCost: number | undefined;
  readonly hoverUnreachable: boolean;
  readonly mpLegend: MapMovementPointLegendState | undefined;
  readonly onMovementModeSelect: ((mode: MapMovementKind) => void) | undefined;
  readonly onHexHover:
    | ((hex: { readonly q: number; readonly r: number } | null) => void)
    | undefined;
  readonly intentComposer: IntentComposerMapProps | undefined;
  readonly onInteractionReady: (interaction: MapInteractionState) => void;
  readonly controls: GameplayLayoutControls;
  readonly physicalAttackIntent: PhysicalAttackIntent | null | undefined;
  readonly interactivePhase: InteractivePhase | undefined;
  readonly maxArmor: Record<string, Record<string, number>>;
  readonly maxStructure: Record<string, Record<string, number>>;
  readonly pilotNames: Record<string, string>;
  readonly heatSinks: Record<string, number>;
  readonly unitSpas: Record<string, readonly IPilotSpaSummary[]>;
  readonly actionContext: ITacticalCommandContext;
  readonly isPlayerTurn: boolean;
  readonly onAction: TacticalActionHandler;
  readonly commandPreviewInputs: ICommandPreviewInputs;
  readonly composerDockContext: IMovementComposerContext | undefined;
  readonly attackComposerContext: IAttackComposerContext | undefined;
  readonly phaseAdvanceControl: PhaseAdvanceControlProps | undefined;
  readonly automaticSteps: IAutomaticSteps;
  readonly onEventLogCollapsedChange: (collapsed: boolean) => void;
}

/**
 * In the battle layout the game master's tools take the place of the unit's own
 * orders: a tap picks the unit to correct and plots nothing.
 */
function withoutUnitOrders(
  view: IGameplayLayoutViewProps,
): IGameplayLayoutViewProps {
  return {
    ...view,
    planningPanel: undefined,
    intentComposer: undefined,
    composerDockContext: undefined,
    attackComposerContext: undefined,
    mpLegend: undefined,
    onMovementModeSelect: undefined,
  };
}

export function GameplayLayoutView(
  props: IGameplayLayoutViewProps,
): React.ReactElement {
  const gmTools = props.shellMode === 'gm';
  const view = gmTools ? withoutUnitOrders(props) : props;
  const {
    className,
    session,
    interactiveSession,
    phaseQueueProjection,
    shellMode,
    gmIntervention,
    commandGate,
    localFogPlayerId,
    playerSide,
    selectedUnitId,
    layout,
    tokens,
    visibleEvents,
    movementEvents,
    eventActorLookup,
    eventWeaponLookup,
    selectedUnitModel,
    fogContactFor,
    hexTerrain,
    tacticalProjectionFrame,
    movementRange,
    activeTargetId,
    unitWeapons,
    selectedWeaponIds,
    highlightPath,
    hoverMpCost,
    hoverUnreachable,
    mpLegend,
    onMovementModeSelect,
    onHexHover,
    intentComposer,
    onInteractionReady,
    controls,
    physicalAttackIntent,
    interactivePhase,
    maxArmor,
    maxStructure,
    pilotNames,
    heatSinks,
    unitSpas,
    actionContext,
    isPlayerTurn,
    onAction,
    commandPreviewInputs,
    composerDockContext,
    attackComposerContext,
    phaseAdvanceControl,
    onEventLogCollapsedChange,
  } = view;
  const { compact } = view;
  const fullscreen = useBattleFullscreen(session.id);
  // Set Initiative is one of the tools, so the choice does not cover them.
  const choosing = !gmTools && !!pendingInitiativeWinner(session);
  const activeId = phaseQueueProjection.activeUnitId;
  const busy = commandGate?.available === false || !isPlayerTurn;
  const flightDraft = useGameplaySelector((state) => state.flightOrders);
  const showsFlightOrders =
    activeId === selectedUnitId &&
    !!unitToFly(session, activeId, playerSide, flightDraft);
  const freeOrder = view.serverBattle?.freeOrder;
  const mover = activeId ? session.currentState.units[activeId] : undefined;
  const stay =
    mover &&
    stayOrders(mover, view.composerDockContext?.capability?.movementMode);
  // The flight orders carry their own pass, "Fly Straight On".
  const passControl =
    !gmTools &&
    !showsFlightOrders &&
    viewerSideOf(view) &&
    activeId &&
    session.currentState.units[activeId]?.side === playerSide &&
    !view.commandedBy(activeId)
      ? {
          unitName: eventActorLookup[activeId] ?? activeId,
          disabled: busy,
          disabledReason:
            commandGate?.available === false ? commandGate.reason : undefined,
          ...(freeOrder
            ? {
                stay: stay === 'pass' ? stay : undefined,
                endsPhase: freeOrder.endPhase,
                onPass: freeOrder.endPhase.run,
              }
            : {
                stay,
                onPass: () => onAction('pass-activation', { unitId: activeId }),
              }),
        }
      : undefined;
  const logged = useFindRows(session, visibleEvents, viewerSideOf(view));
  const eventLog = (
    <GameplayEventLogSlot
      visibleEvents={logged}
      collapsed={layout.eventLogCollapsed}
      onCollapsedChange={onEventLogCollapsedChange}
      actorLookup={eventActorLookup}
      locatedUnitIds={controls.locatedUnitIds}
      onCenterUnit={controls.centerOnUnit}
      wentBackTo={view.serverBattle?.wentBackTo}
    />
  );
  const supplemental = {
    pilotNames,
    unitWeapons,
    maxArmor,
    maxStructure,
    heatSinks,
  };
  const sheetFor = (id: string | null) => {
    const selected = id === selectedUnitId;
    const info = id
      ? (session.units.find((unit) => unit.id === id) ?? null)
      : null;
    const contact = id ? fogContactFor(id) : null;
    const sheet = (
      <RecordSheetBody
        selectedUnitId={id}
        selectedUnit={
          selected
            ? selectedUnitModel.selectedUnit
            : id && !contact
              ? session.currentState.units[id]
              : null
        }
        selectedUnitInfo={selected ? selectedUnitModel.selectedUnitInfo : info}
        selectedUnitFromSession={
          selected ? selectedUnitModel.selectedUnitFromSession : info
        }
        selectedUnitFogContact={
          selected ? selectedUnitModel.selectedUnitFogContact : contact
        }
        {...supplemental}
        unitSpas={unitSpas}
        visibleEvents={visibleEvents}
        heatToCome={id && !contact ? heatToCome(session, id) : 0}
        roster={session.units}
        passengers={session.currentState.passengers}
      />
    );
    return (
      <>
        {id && !contact && !view.commandedBy(id) && (
          <C3NetworkOrder
            session={session}
            unitId={id}
            playerSide={playerSide}
            disabled={commandGate?.available === false}
            onAction={onAction}
          />
        )}
        {sheet}
      </>
    );
  };
  const inspectSheet = (id: string | null) => {
    const commander = id && view.commandedBy(id);
    return (
      <>
        {commander && (
          <Notice tone="info" className="mb-2">
            {commander} commands this unit.
          </Notice>
        )}
        <RecordSheetOrInspector
          selectedUnitId={id}
          session={session}
          viewerPlayerId={localFogPlayerId}
          viewerSide={viewerSideOf(view)}
          fogContactFor={fogContactFor}
          supplemental={supplemental}
          friendlyRecordSheet={sheetFor(id)}
        />
      </>
    );
  };
  const turnBar = (
    <>
      <LocalTurnBar
        floatingResults={!compact}
        session={session}
        activeUnitId={compact ? null : activeId}
        events={visibleEvents}
        viewer={viewerSideOf(view)}
        busy={busy}
        names={eventActorLookup}
        weaponNames={eventWeaponLookup}
        onAction={onAction}
      />
      {view.serverBattle?.onOpponent &&
        pendingInitiativeWinner(session) &&
        pendingInitiativeWinner(session) !== playerSide && (
          <button
            type="button"
            className="bg-tactical-primary text-tactical-surface min-h-11 rounded-full px-4 font-semibold"
            disabled={commandGate?.available === false}
            onClick={view.serverBattle.onOpponent}
          >
            Resolve enemy choice
          </button>
        )}
    </>
  );
  const board = (
    <GameplayMainContentArea
      serverBattle={view.serverBattle}
      watching={shellMode === 'spectator'}
      session={session}
      tokens={tokens}
      movementEvents={movementEvents}
      visibleEvents={visibleEvents}
      selectedUnit={selectedUnitModel.selectedUnit}
      hexTerrain={hexTerrain}
      tacticalProjectionFrame={tacticalProjectionFrame}
      movementRange={movementRange}
      activeTargetId={activeTargetId}
      unitWeapons={unitWeapons}
      selectedWeaponIds={selectedWeaponIds}
      playerSide={playerSide}
      highlightPath={highlightPath}
      hoverMpCost={hoverMpCost}
      hoverUnreachable={hoverUnreachable}
      mpLegend={mpLegend}
      onMovementModeSelect={onMovementModeSelect}
      onHexHover={onHexHover}
      intentComposer={intentComposer}
      onInteractionReady={onInteractionReady}
      controls={controls}
      physicalAttackIntent={physicalAttackIntent}
    />
  );
  const dock = (
    <GameplayActionDockSlot
      serverBattle={view.serverBattle}
      hasPhaseAdvanceControl={phaseAdvanceControl !== undefined}
      phaseAdvanceLabel={
        session.currentState.sequencedTurns
          ? phaseAdvanceControl?.label
          : undefined
      }
      pendingUnitCount={
        phaseQueueProjection.phase === actionContext.phase
          ? phaseQueueProjection.unresolvedUnits.length
          : undefined
      }
      actionContext={actionContext}
      shellMode={shellMode}
      gmIntervention={gmIntervention}
      commandGate={commandGate}
      onAction={onAction}
      commandPreviewInputs={commandPreviewInputs}
      composerDockContext={composerDockContext}
      attackComposerContext={attackComposerContext}
      interactivePhase={interactivePhase}
      isPlayerTurn={isPlayerTurn}
      interactiveSession={interactiveSession}
      sessionId={session.id}
      playerSide={playerSide}
      selectedUnit={selectedUnitModel.selectedUnit}
    />
  );
  return (
    <BattleSidesProvider units={session.units}>
      <ElectedSpottersProvider>
        <div
          className={`bg-surface-base flex h-full min-h-0 flex-col overflow-hidden ${className}`}
          data-testid="gameplay-layout"
        >
          <PlayableBattle
            key={session.id}
            fullscreen={fullscreen}
            view={view}
            board={board}
            dock={dock}
            inspectSheet={inspectSheet}
            turnBar={turnBar}
            choosing={choosing}
            passControl={passControl}
            history={eventLog}
          />
        </div>
      </ElectedSpottersProvider>
    </BattleSidesProvider>
  );
}
