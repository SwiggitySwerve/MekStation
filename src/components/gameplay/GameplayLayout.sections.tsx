import React, { useCallback, useEffect, useState } from 'react';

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

import { IconButton } from '@/components/ui/IconButton';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { DEFAULT_MAP_LAYER_STATE } from '@/types/gameplay';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import { holdStatusLines } from '@/utils/gameplay/battlearmor/swarm';
import { passengerStatusLines } from '@/utils/gameplay/gameState/passengerState';
import { isPhaseActivationEligible } from '@/utils/gameplay/unitOperability';

import type { IFoggedContact } from './fogVisibility';
import type { MapInteractionState } from './HexMapDisplay/useMapInteraction';

import { useBattleSurface } from './compactBattle/BattleSurface';
import { ConcedeButton } from './ConcedeButton';
import { DeclareResultControl } from './DeclareResultControl';
import { FoggedContactPanel } from './FoggedContactPanel';
import { HotkeyHelpOverlay, HotkeyHintBadge } from './help/HotkeyHelpOverlay';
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

export function useResponsiveRecordSheet(): {
  readonly isNarrow: boolean;
  readonly drawerOpen: boolean;
  readonly handleToggleDrawer: () => void;
} {
  const [isNarrow, setIsNarrow] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 1024;
  });
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023.98px)');
    const update = () => setIsNarrow(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!isNarrow) setDrawerOpen(false);
  }, [isNarrow]);

  const handleToggleDrawer = useCallback(() => {
    setDrawerOpen((open) => !open);
  }, []);

  return { isNarrow, drawerOpen, handleToggleDrawer };
}

interface MapOverlayChildrenProps {
  readonly showTray: boolean;
  readonly mapTools?: React.ReactNode;
  readonly mapRadius: number;
  readonly tokens: Parameters<typeof Minimap>[0]['tokens'];
  readonly camera: {
    readonly zoom: number;
    readonly pan: { readonly x: number; readonly y: number };
  };
  readonly onCenterAt: (world: { x: number; y: number }) => void;
  readonly onDragPan: (worldDelta: { x: number; y: number }) => void;
  readonly minimapVisible: boolean;
  readonly hideHint?: boolean;
  readonly helpOpen: boolean;
  readonly onCloseHelp: () => void;
}

export function MapOverlayChildren({
  showTray,
  mapTools,
  mapRadius,
  tokens,
  camera,
  onCenterAt,
  onDragPan,
  minimapVisible,
  helpOpen,
  hideHint,
  onCloseHelp,
}: MapOverlayChildrenProps): React.ReactElement {
  const compact = useBattleSurface() !== null;
  return (
    <>
      {showTray && (
        <>
          <div
            aria-hidden="true"
            data-map-fit-inset
            className="pointer-events-none absolute inset-y-0 right-0 w-(--tactical-tray-width)"
          />
          {mapTools}
        </>
      )}
      <Minimap
        compact={compact}
        radius={mapRadius}
        tokens={tokens}
        camera={camera}
        onCenterAt={onCenterAt}
        onDragPan={onDragPan}
        visible={minimapVisible}
      />
      <HotkeyHelpOverlay open={helpOpen} onClose={onCloseHelp} />
      {!hideHint && <HotkeyHintBadge />}
    </>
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

interface RecordSheetDrawerProps {
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly children: React.ReactNode;
}

export function RecordSheetDrawer({
  open,
  onToggle,
  children,
}: RecordSheetDrawerProps): React.ReactElement | null {
  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-30 bg-black/40"
        onClick={onToggle}
        data-testid="record-sheet-drawer-backdrop"
        aria-hidden="true"
      />
      <aside
        id="record-sheet-drawer"
        className="bg-surface-base fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col shadow-xl"
        role="dialog"
        aria-label="Unit record sheet"
        data-testid="record-sheet-drawer"
      >
        <div className="border-border-theme-subtle flex items-center justify-between border-b px-4 py-2">
          <h2 className="text-text-theme-muted text-sm font-semibold tracking-wide uppercase">
            Record Sheet
          </h2>
          <IconButton
            icon="close"
            label="Close record sheet"
            onClick={onToggle}
            data-testid="record-sheet-drawer-close"
          />
        </div>
        <div className="flex-1 overflow-hidden">{children}</div>
      </aside>
    </>
  );
}

interface HitChancePanelProps {
  readonly hitChance: number | null | undefined;
}

export function HitChancePanel({
  hitChance,
}: HitChancePanelProps): React.ReactElement | null {
  if (hitChance === undefined || hitChance === null) return null;

  return (
    <div
      className="bg-surface-deep/90 absolute bottom-4 left-4 rounded-lg px-4 py-3 text-white shadow-lg"
      data-testid="hit-chance-panel"
    >
      <div className="text-text-theme-secondary text-xs tracking-wider uppercase">
        Hit Chance
      </div>
      <div className="text-2xl font-bold text-amber-400">{hitChance}%</div>
    </div>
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
