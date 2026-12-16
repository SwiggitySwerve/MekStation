/** @spec openspec/specs/tactical-map-interface/spec.md */
import React from 'react';

import type { InteractivePhase } from '@/stores/useGameplayStore';
import type {
  GameSide,
  IGameEvent,
  IGameSession,
  IHexTerrain,
  ILayoutConfig,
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
import type { CommandAvailability } from '@/types/gameplay/TacticalCommandInterfaces';
import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';
import type { ITacticalMapProjectionFrame } from '@/utils/gameplay/tacticalMapProjection';

import type { IAttackComposerContext } from './AttackIntentComposer';
import type { IFoggedContact } from './fogVisibility';
import type { GameplayLayoutControls } from './GameplayLayout.controls';
import type { SelectedUnitModel } from './GameplayLayout.selection';
import type { IntentComposerMapProps } from './GameplayLayout.types';
import type {
  MapMovementKind,
  MapMovementPointLegendState,
} from './HexMapDisplay/HexMapDisplay.types';
import type { MapInteractionState } from './HexMapDisplay/useMapInteraction';
import type { IMovementComposerContext } from './MovementIntentComposer';
import type { PhysicalAttackIntent } from './PhysicalAttackPanel';
import type {
  ICommandPreviewInputs,
  IGmTacticalInterventionSurface,
} from './TacticalActionDock';
import type { PhaseAdvanceControlProps } from './TacticalTurnRail';

import { GameplayActionDockSlot } from './GameplayLayout.actionDockSlot';
import { RecordSheetOrInspector } from './GameplayLayout.desktopRightTray';
import {
  GameplayEventLogSlot,
  GameplayMobileRecordSheetDrawer,
} from './GameplayLayout.drawerAndFeed';
import {
  GameplayMainContentArea,
  type GameplayLayoutLensState,
} from './GameplayLayout.mainContent';
import { RecordSheetBody } from './GameplayLayout.sections';
import { GameplayTopBand } from './GameplayLayout.topBand';
import { TacticalCommandShell } from './TacticalCommandShell';
import { TacticalTurnRail } from './TacticalTurnRail';

type PhaseQueueProjection = React.ComponentProps<
  typeof TacticalTurnRail
>['projection'];

interface GameplayLayoutViewProps {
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
  readonly isNarrow: boolean;
  readonly drawerOpen: boolean;
  readonly onToggleDrawer: () => void;
  readonly layout: ILayoutConfig;
  readonly containerRef: React.RefObject<HTMLDivElement | null>;
  readonly onStartDragging: () => void;
  readonly lensState: GameplayLayoutLensState;
  readonly tokens: readonly IUnitToken[];
  readonly visibleEvents: readonly IGameEvent[];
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
  readonly hitChance: number | null | undefined;
  readonly maxArmor: Record<string, Record<string, number>>;
  readonly maxStructure: Record<string, Record<string, number>>;
  readonly pilotNames: Record<string, string>;
  readonly heatSinks: Record<string, number>;
  readonly unitSpas: Record<string, readonly IPilotSpaSummary[]>;
  readonly actionContext: ITacticalCommandContext;
  readonly canUndo: boolean;
  readonly isPlayerTurn: boolean;
  readonly onAction: TacticalActionHandler;
  readonly commandPreviewInputs: ICommandPreviewInputs;
  readonly composerDockContext: IMovementComposerContext | undefined;
  readonly attackComposerContext: IAttackComposerContext | undefined;
  readonly phaseAdvanceControl: PhaseAdvanceControlProps | undefined;
  readonly onEventLogCollapsedChange: (collapsed: boolean) => void;
}

export function GameplayLayoutView({
  className,
  planningPanel,
  session,
  interactiveSession,
  phaseQueueProjection,
  shellMode,
  gmIntervention,
  commandGate,
  localFogPlayerId,
  playerSide,
  selectedUnitId,
  onUnitSelect,
  isNarrow,
  drawerOpen,
  onToggleDrawer,
  layout,
  containerRef,
  onStartDragging,
  lensState,
  tokens,
  visibleEvents,
  eventActorLookup,
  eventWeaponLookup,
  selectedUnitModel,
  fogContactFor,
  isHiddenFromViewer,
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
  hitChance,
  maxArmor,
  maxStructure,
  pilotNames,
  heatSinks,
  unitSpas,
  actionContext,
  canUndo,
  isPlayerTurn,
  onAction,
  commandPreviewInputs,
  composerDockContext,
  attackComposerContext,
  phaseAdvanceControl,
  onEventLogCollapsedChange,
}: GameplayLayoutViewProps): React.ReactElement {
  const eventLog = (
    <GameplayEventLogSlot
      visibleEvents={visibleEvents}
      collapsed={layout.eventLogCollapsed}
      onCollapsedChange={onEventLogCollapsedChange}
      actorLookup={eventActorLookup}
      weaponLookup={eventWeaponLookup}
      floating={!isNarrow}
    />
  );
  const recordSheetBody = (
    <RecordSheetBody
      selectedUnitId={selectedUnitId}
      selectedUnit={selectedUnitModel.selectedUnit}
      selectedUnitInfo={selectedUnitModel.selectedUnitInfo}
      selectedUnitFromSession={selectedUnitModel.selectedUnitFromSession}
      selectedUnitFogContact={selectedUnitModel.selectedUnitFogContact}
      maxArmor={maxArmor}
      maxStructure={maxStructure}
      unitWeapons={unitWeapons}
      pilotNames={pilotNames}
      heatSinks={heatSinks}
      unitSpas={unitSpas}
      visibleEvents={visibleEvents}
    />
  );

  return (
    <TacticalCommandShell
      viewerPlayerId={localFogPlayerId}
      shellMode={shellMode}
      sessionId={session.id}
    >
      <div
        className={`bg-surface-base flex h-full min-h-0 flex-col overflow-x-hidden overflow-y-auto ${className}`}
        data-testid="gameplay-layout"
      >
        <GameplayTopBand
          projection={phaseQueueProjection}
          session={session}
          shellMode={shellMode}
          playerSide={playerSide}
          isHiddenFromViewer={isHiddenFromViewer}
          selectedUnitId={selectedUnitId}
          onUnitSelect={onUnitSelect}
          isNarrow={isNarrow}
          drawerOpen={drawerOpen}
          onToggleDrawer={onToggleDrawer}
          phaseAdvanceControl={phaseAdvanceControl}
        />
        <GameplayMainContentArea
          planningPanel={planningPanel}
          eventLog={eventLog}
          onEventLogCollapsedChange={onEventLogCollapsedChange}
          containerRef={containerRef}
          isNarrow={isNarrow}
          lensState={lensState}
          layout={layout}
          session={session}
          tokens={tokens}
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
          interactivePhase={interactivePhase}
          hitChance={hitChance}
          onStartDragging={onStartDragging}
          selectedUnitId={selectedUnitId}
          localFogPlayerId={localFogPlayerId}
          fogContactFor={fogContactFor}
          recordSheetBody={recordSheetBody}
          maxArmor={maxArmor}
          maxStructure={maxStructure}
          pilotNames={pilotNames}
          heatSinks={heatSinks}
        />
        <GameplayMobileRecordSheetDrawer
          isNarrow={isNarrow}
          drawerOpen={drawerOpen}
          onToggleDrawer={onToggleDrawer}
        >
          {/* Same friendly/opponent split as the desktop tray, so the
              drawer never shows an enemy's full record sheet. */}
          <RecordSheetOrInspector
            selectedUnitId={selectedUnitId}
            session={session}
            viewerPlayerId={localFogPlayerId}
            viewerSide={playerSide}
            fogContactFor={fogContactFor}
            supplemental={{
              pilotNames,
              unitWeapons,
              maxArmor,
              maxStructure,
              heatSinks,
            }}
            friendlyRecordSheet={recordSheetBody}
          />
        </GameplayMobileRecordSheetDrawer>
        {isNarrow && planningPanel}
        <GameplayActionDockSlot
          hasPhaseAdvanceControl={phaseAdvanceControl !== undefined}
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
          canUndo={canUndo}
          interactiveSession={interactiveSession}
          sessionId={session.id}
          playerSide={playerSide}
          selectedUnit={selectedUnitModel.selectedUnit}
        />
        {isNarrow && eventLog}
      </div>
    </TacticalCommandShell>
  );
}
