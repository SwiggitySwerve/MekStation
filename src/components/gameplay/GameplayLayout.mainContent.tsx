import React from 'react';

import type { InteractivePhase } from '@/stores/useGameplayStore';
import type {
  GameSide,
  IGameEvent,
  IGameSession,
  IHexTerrain,
  ILayoutConfig,
  IMovementRangeHex,
  IUnitGameState,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';
import type { ITacticalMapProjectionFrame } from '@/utils/gameplay/tacticalMapProjection';

import type { IFoggedContact } from './fogVisibility';
import type { GameplayLayoutControls } from './GameplayLayout.controls';
import type { IntentComposerMapProps } from './GameplayLayout.types';
import type {
  MapMovementKind,
  MapMovementPointLegendState,
} from './HexMapDisplay/HexMapDisplay.types';
import type { MapInteractionState } from './HexMapDisplay/useMapInteraction';
import type { PhysicalAttackIntent } from './PhysicalAttackPanel';

import { DesktopRightTray } from './GameplayLayout.desktopRightTray';
import { GameplayMapPanel } from './GameplayLayout.mapPanel';
import {
  GameplayMapTools,
  type GameplayLayoutLensState,
} from './GameplayLayout.mapTools';
import { useTacticalShell } from './TacticalCommandShell';

export type { GameplayLayoutLensState } from './GameplayLayout.mapTools';

export function GameplayMainContentArea({
  planningPanel,
  eventLog,
  onEventLogCollapsedChange,
  containerRef,
  isNarrow,
  lensState,
  layout,
  session,
  tokens,
  visibleEvents,
  selectedUnit,
  hexTerrain,
  tacticalProjectionFrame,
  movementRange,
  activeTargetId,
  unitWeapons,
  selectedWeaponIds,
  playerSide,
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
  onStartDragging,
  selectedUnitId,
  localFogPlayerId,
  fogContactFor,
  recordSheetBody,
  maxArmor,
  maxStructure,
  pilotNames,
  heatSinks,
}: {
  readonly planningPanel?: React.ReactNode;
  readonly eventLog: React.ReactNode;
  readonly onEventLogCollapsedChange: (collapsed: boolean) => void;
  readonly containerRef: React.RefObject<HTMLDivElement | null>;
  readonly isNarrow: boolean;
  readonly lensState: GameplayLayoutLensState;
  readonly layout: ILayoutConfig;
  readonly session: IGameSession;
  readonly tokens: readonly IUnitToken[];
  readonly visibleEvents: readonly IGameEvent[];
  readonly selectedUnit: IUnitGameState | null;
  readonly hexTerrain: readonly IHexTerrain[];
  readonly tacticalProjectionFrame: ITacticalMapProjectionFrame;
  readonly movementRange: readonly IMovementRangeHex[];
  readonly activeTargetId: string | null;
  readonly unitWeapons: Record<string, readonly IWeaponStatus[]>;
  readonly selectedWeaponIds?: readonly string[];
  readonly playerSide: GameSide;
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
  readonly onStartDragging: () => void;
  readonly selectedUnitId: string | null;
  readonly localFogPlayerId: string;
  readonly fogContactFor: (unitId: string) => IFoggedContact | null;
  readonly recordSheetBody: React.ReactNode;
  readonly maxArmor: Record<string, Record<string, number>>;
  readonly maxStructure: Record<string, Record<string, number>>;
  readonly pilotNames: Record<string, string>;
  readonly heatSinks: Record<string, number>;
}): React.ReactElement {
  const { state } = useTacticalShell();
  const inspected = state.inspectedUnit ?? selectedUnitId;
  const showPanel = !isNarrow && inspected !== null;
  const width = showPanel ? layout.mapPanelWidth : 100;
  // Keep the world viewport stable between a token's first and second click.
  // Only the inspector and the instruments on the right edge move.
  const trayWidth = showPanel
    ? `clamp(${layout.minPanelWidth}px, ${100 - width}%, ${layout.emphasis === 'balanced' ? '80%' : '27.5rem'})`
    : '0px';
  return (
    <div
      ref={containerRef}
      style={{ '--tactical-tray-width': trayWidth } as React.CSSProperties}
      className={`relative isolate flex flex-1 overflow-hidden ${
        isNarrow
          ? `${session.currentState.battleMorale ? 'min-h-56' : 'min-h-[11rem]'} flex-shrink-0`
          : 'min-h-[35vh]'
      }`}
      data-testid="gameplay-main-content"
    >
      <GameplayMapPanel
        isNarrow={isNarrow}
        mapPanelWidth={width}
        mapTools={
          <GameplayMapTools
            lensState={lensState}
            eventLog={eventLog}
            logCollapsed={layout.eventLogCollapsed}
            onLogCollapsedChange={onEventLogCollapsedChange}
          />
        }
        session={session}
        tokens={tokens}
        visibleEvents={visibleEvents}
        selectedUnit={selectedUnit}
        hexTerrain={hexTerrain}
        tacticalProjectionFrame={tacticalProjectionFrame}
        movementRange={movementRange}
        playerSide={playerSide as GameSide}
        activeTargetId={activeTargetId}
        selectedWeaponIds={selectedWeaponIds}
        unitWeapons={unitWeapons}
        highlightPath={highlightPath}
        hoverMpCost={hoverMpCost ?? undefined}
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
      />
      {!isNarrow && (
        <DesktopRightTray
          expanded={showPanel}
          planningPanel={planningPanel}
          selectedUnitId={selectedUnitId}
          session={session}
          viewerPlayerId={localFogPlayerId}
          fogContactFor={fogContactFor}
          viewerSide={playerSide}
          onStartDragging={onStartDragging}
          friendlyRecordSheet={recordSheetBody}
          supplemental={{
            maxArmor,
            maxStructure,
            pilotNames,
            unitWeapons,
            heatSinks,
          }}
        />
      )}
    </div>
  );
}
