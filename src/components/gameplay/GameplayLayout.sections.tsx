import React, { useContext } from 'react';

import type {
  IGameState,
  GameSide,
  IGameEvent,
  IGameUnit,
  IUnitGameState,
  IPilotSpaSummary,
  IWeaponStatus,
} from '@/types/gameplay';
import type {
  IGameplaySessionIntents,
  IGameplaySessionPort,
} from '@/types/gameplay/GameplaySessionPort';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { DEFAULT_MAP_LAYER_STATE } from '@/types/gameplay';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import { holdStatusLines } from '@/utils/gameplay/battlearmor/swarm';
import { passengerStatusLines } from '@/utils/gameplay/transport/passengers';
import { isPhaseActivationEligible } from '@/utils/gameplay/unitOperability';

import type { IFoggedContact } from './fogVisibility';
import type { MapInteractionState } from './HexMapDisplay/useMapInteraction';

import { ConcedeButton } from './ConcedeButton';
import { DeclareResultControl } from './DeclareResultControl';
import { FoggedContactPanel } from './FoggedContactPanel';
import { MapCameraContext } from './HexMapDisplay/TabletopContext';
import { Minimap } from './minimap/Minimap';
import { pilotDisplayName } from './pilotDisplayName';
import { RecordSheetDisplay } from './RecordSheetDisplay';
import {
  projectRecordSheetWeapons,
  recordSheetHeatDissipation,
  recordSheetHeatSinkCount,
} from './recordSheetLiveFacts';
import { WithdrawControl, WithdrawDisclosure } from './WithdrawControl';

export const noopInteraction: MapInteractionState = {
  svgRef: { current: null },
  cameraLayerRef: { current: null },
  viewportSizerRef: { current: null },
  viewportSize: null,
  transformedViewBox: '0 0 0 0',
  renderedViewBox: '0 0 0 0',
  overscan: 0,
  viewBox: { x: 0, y: 0, width: 0, height: 0 },
  zoom: 1,
  pan: { x: 0, y: 0 },
  setZoom: () => {},
  setPan: () => {},
  zoomBy: () => {},
  projectionMode: 'topDown',
  setProjectionMode: () => {},
  isometricRotationStep: 0,
  setIsometricRotationStep: () => {},
  rotateIsometricLeft: () => {},
  rotateIsometricRight: () => {},
  layerState: DEFAULT_MAP_LAYER_STATE,
  setLayerVisibility: () => {},
  showMovementOverlay: false,
  setShowMovementOverlay: () => {},
  showElevationBadges: true,
  setShowElevationBadges: () => {},
  showCoverOverlay: false,
  setShowCoverOverlay: () => {},
  showFiringArcOverlay: true,
  setShowFiringArcOverlay: () => {},
  showLOSOverlay: false,
  setShowLOSOverlay: () => {},
  panBy: () => {},
  zoomTo: () => {},
  centerOn: () => {},
  resetView: () => {},
  handleWheel: () => {},
  handlePointerDown: () => {},
  handleMouseDown: () => {},
  handleMouseMove: () => {},
  handleMouseUp: () => {},
  handleMouseLeave: () => {},
  handlePointerEnd: () => {},
  handleKeyDown: () => {},
  handleTouchStart: () => {},
  handleTouchMove: () => {},
  handleTouchEnd: () => {},
};

interface MapOverlayChildrenProps {
  readonly mapRadius: number;
  readonly tokens: Parameters<typeof Minimap>[0]['tokens'];
  readonly onCenterAt: (world: { x: number; y: number }) => void;
  readonly onDragPan: (worldDelta: { x: number; y: number }) => void;
  readonly minimapVisible: boolean;
}

export function MapOverlayChildren({
  mapRadius,
  tokens,
  onCenterAt,
  onDragPan,
  minimapVisible,
}: MapOverlayChildrenProps): React.ReactElement {
  const camera = useContext(MapCameraContext);
  return (
    <Minimap
      radius={mapRadius}
      tokens={tokens}
      camera={camera}
      onCenterAt={onCenterAt}
      onDragPan={onDragPan}
      visible={minimapVisible}
    />
  );
}

interface RecordSheetBodyProps {
  readonly selectedUnitId: string | null;
  readonly selectedUnit: IUnitGameState | null;
  readonly selectedUnitInfo: {
    readonly name: string;
    readonly side: GameSide;
  } | null;
  readonly selectedUnitFromSession: IGameUnit | null;
  /** Set when fog hides the selected unit; `selectedUnit` is then null. */
  readonly selectedUnitFogContact: IFoggedContact | null;
  readonly maxArmor: Record<string, Record<string, number>>;
  readonly maxStructure: Record<string, Record<string, number>>;
  readonly unitWeapons: Record<string, readonly IWeaponStatus[]>;
  readonly pilotNames: Record<string, string>;
  readonly heatSinks: Record<string, number>;
  readonly unitSpas: Record<string, readonly IPilotSpaSummary[]>;
  readonly visibleEvents: readonly IGameEvent[];
  /** Heat made this turn that the Heat phase still has to add. */
  readonly heatToCome?: number;
  /** Every unit of the battle, to name who swarms whom and who rides. */
  readonly roster?: readonly IGameUnit[];
  readonly passengers?: IGameState['passengers'];
}

export function RecordSheetBody({
  selectedUnitId,
  selectedUnit,
  selectedUnitInfo,
  selectedUnitFromSession,
  selectedUnitFogContact,
  maxArmor,
  maxStructure,
  unitWeapons,
  pilotNames,
  heatSinks,
  unitSpas,
  visibleEvents,
  heatToCome,
  roster,
  passengers,
}: RecordSheetBodyProps): React.ReactElement {
  if (selectedUnitFogContact && selectedUnitInfo) {
    return (
      <FoggedContactPanel
        name={selectedUnitInfo.name}
        designation={selectedUnitFromSession?.unitRef ?? null}
        contact={selectedUnitFogContact}
      />
    );
  }
  if (!selectedUnit || !selectedUnitInfo || !selectedUnitFromSession) {
    return (
      <div
        className="text-text-theme-muted flex h-full items-center justify-center"
        data-testid="no-unit-selected"
      >
        <p>Select a unit to view its status</p>
      </div>
    );
  }

  const unitId = selectedUnitId ?? '';
  return (
    <RecordSheetDisplay
      // A new sheet per unit, so its counts start at that unit's history.
      key={unitId}
      // The sheet names the pilot on a line of its own.
      unitName={selectedUnitFromSession.designName ?? selectedUnitInfo.name}
      designation={selectedUnitFromSession.unitRef}
      state={selectedUnit}
      maxArmor={maxArmor[unitId] || {}}
      maxStructure={maxStructure[unitId] || {}}
      // The unitWeapons map is an adoption-time snapshot, so fold in the
      // selected unit's LIVE ammo and destroyed or jammed mounts here.
      weapons={projectRecordSheetWeapons(
        unitWeapons[unitId] || [],
        selectedUnit,
      )}
      pilotName={pilotDisplayName(pilotNames, unitId)}
      gunnery={selectedUnit.gunnery ?? selectedUnitFromSession.gunnery}
      piloting={selectedUnit.piloting ?? selectedUnitFromSession.piloting}
      heatSinks={recordSheetHeatSinkCount(heatSinks[unitId])}
      heatDissipation={recordSheetHeatDissipation(
        heatSinks[unitId],
        selectedUnitFromSession,
        selectedUnit,
      )}
      side={selectedUnitInfo.side}
      spas={selectedUnitId ? (unitSpas[selectedUnitId] ?? []) : []}
      unitId={selectedUnitId ?? undefined}
      events={visibleEvents}
      statusLines={[
        ...holdStatusLines(selectedUnit, roster ?? []),
        ...passengerStatusLines({ passengers }, unitId, roster ?? []),
      ]}
      heatToCome={heatToCome}
      armorPerTrooper={
        selectedUnitFromSession.battleArmorInit?.armorPointsPerTrooper
      }
      className="h-full"
    />
  );
}

/**
 * Props for `WithdrawalTrailingActions` — the action-bar trailing slot
 * holding the per-unit withdraw control plus the always-visible
 * concede button.
 */
export interface WithdrawalTrailingActionsProps {
  /** Live engine session — provides `declareWithdrawal` + `concede`. */
  readonly interactiveSession: IGameplaySessionPort & IGameplaySessionIntents;
  /** Session id used to build the post-battle / victory route. */
  readonly sessionId: string;
  /** Side this UI player controls. */
  readonly playerSide: GameSide;
  /** Currently selected unit, or `null` / `undefined` when none. */
  readonly selectedUnit: IUnitGameState | null | undefined;
  /** Whether it is the player's turn to act. */
  readonly isPlayerTurn: boolean;
}

/**
 * Per `add-combat-morale-and-withdrawal` § 4.1: the action-bar trailing
 * actions. A declared withdrawal shows as a status badge. On the player's
 * turn, a selected, still-in-play friendly unit gets a compact Withdraw
 * disclosure that opens the edge picker. Concede is always present. Off
 * turn there is no withdraw control: a disabled one explains nothing that
 * the instruction line does not already say.
 */
export function WithdrawalTrailingActions({
  interactiveSession,
  sessionId,
  playerSide,
  selectedUnit,
  isPlayerTurn,
}: WithdrawalTrailingActionsProps): React.ReactElement {
  const ownedInPlay =
    isPhaseActivationEligible(selectedUnit ?? undefined) &&
    selectedUnit?.side === playerSide;

  return (
    <div className="flex flex-wrap items-center gap-3">
      {ownedInPlay && selectedUnit.isWithdrawing && (
        <WithdrawControl
          unitId={selectedUnit.id}
          isWithdrawing
          edge={selectedUnit.retreatTargetEdge}
          onDeclareWithdrawal={() => {}}
        />
      )}
      {/* An aircraft in flight leaves by its flight orders. */}
      {ownedInPlay &&
        !selectedUnit.isWithdrawing &&
        !isInFlight(selectedUnit) &&
        isPlayerTurn && (
          <WithdrawDisclosure
            unitId={selectedUnit.id}
            onDeclareWithdrawal={(unitId, edge) => {
              interactiveSession.declareWithdrawal(unitId, edge);
              const state = useGameplayStore.getState();
              if (state.interactiveSession === interactiveSession)
                state.setSession(interactiveSession.getSession());
            }}
          />
        )}
      <DeclareResultControl
        session={interactiveSession.getSession()}
        side={playerSide}
        authority="alone"
        onDeclare={(winner) => {
          // Concede's watcher below opens the victory screen.
          interactiveSession.declareResult(undefined, winner);
          const state = useGameplayStore.getState();
          if (state.interactiveSession === interactiveSession)
            state.setSession(interactiveSession.getSession());
        }}
      />
      <ConcedeButton
        interactiveSession={interactiveSession}
        sessionId={sessionId}
        playerSide={playerSide}
      />
    </div>
  );
}
