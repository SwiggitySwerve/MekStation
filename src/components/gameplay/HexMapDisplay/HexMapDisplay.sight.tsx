import React from 'react';

import { FiringArcOverlay } from '@/components/gameplay/overlays/FiringArcOverlay';
import { LineOfSightArea } from '@/components/gameplay/overlays/LineOfSightArea';
import { LineOfSightOverlay } from '@/components/gameplay/overlays/LineOfSightOverlay';
import { GamePhase } from '@/types/gameplay';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { HexMapDisplayState } from './HexMapDisplay.stateTypes';
import type { HexMapDisplayProps } from './HexMapDisplay.types';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { useMapLosContext } from './HexMapDisplay.hoverLos';

interface ISightProps {
  readonly board: HexMapDisplayState;
  readonly options: HexMapDisplayProps;
  readonly observer: HexMapDisplayState['selectedToken'];
  readonly plannedHex: HexMapDisplayProps['selectedHex'];
  readonly areaVisible: boolean;
  readonly compactTabletop: boolean;
}

export function MapSightLayers({
  board,
  options,
  observer,
  plannedHex,
  areaVisible,
  compactTabletop,
}: ISightProps): React.ReactElement {
  const {
    tokens,
    hexGrid,
    interaction,
    selectedUnitPosition,
    planningMovement,
    hasActiveMovementAnimation,
    hexes,
    selectedToken,
    selectedWeaponMaxRange,
    visibleFiringArcs,
    combatRangeLookup,
    hoveredHex,
    hoverCombatInfo,
  } = board;
  const { mpLegend } = options;
  const surface = useBattleSurface();
  const shooting = surface?.shooting;
  // Leave the plotted flight path and the sight area clear of cell borders.
  const outlineMovementArc =
    areaVisible ||
    (planningMovement &&
      !!observer &&
      isInFlight(options.combatState?.units[observer.unitId]));
  const twist =
    shooting && shooting.id === observer?.unitId ? shooting.torso : undefined;
  const origin = plannedHex ?? selectedUnitPosition;
  const sight = useMapLosContext({
    combatState: options.combatState,
    tokens,
    grid: hexGrid,
    optionalRules: options.optionalRules,
    observerId: selectedToken?.unitId,
    origin: plannedHex,
    targetUnitId: options.targetUnitId,
  });

  return (
    <>
      {areaVisible && origin && (
        <LineOfSightArea origin={origin} hexes={hexes} sight={sight} />
      )}
      {interaction.showFiringArcOverlay &&
        !surface?.gmTools &&
        observer &&
        origin &&
        !hasActiveMovementAnimation && (
          <FiringArcOverlay
            unit={{
              coord: origin,
              facing: planningMovement
                ? (options.draftFacing ??
                  options.waypoints?.routeTotal?.facing ??
                  observer.facing)
                : (twist ?? observer.facing),
              unitId: observer.unitId,
            }}
            hexes={hexes}
            maxRange={
              options.combatState?.phase === GamePhase.PhysicalAttack
                ? 1
                : selectedWeaponMaxRange
            }
            visibleArcs={visibleFiringArcs}
            combatProjectionLookup={combatRangeLookup}
            subdued={
              outlineMovementArc ||
              !!shooting ||
              (compactTabletop &&
                Boolean(mpLegend || options.movementRange?.length))
            }
            outlineFront={outlineMovementArc || twist !== undefined}
            zoom={interaction.zoom}
            enabled
            testId="firing-arc-overlay"
          />
        )}

      {interaction.showLOSOverlay &&
        !planningMovement &&
        selectedUnitPosition &&
        hoveredHex &&
        !hasActiveMovementAnimation && (
          <LineOfSightOverlay
            origin={selectedUnitPosition}
            target={hoveredHex}
            grid={hexGrid}
            optionalRules={options.optionalRules}
            losContext={sight.context}
            losUnits={sight.units}
            observerUnitId={sight.observerId}
            targetUnitId={sight.targets.get(coordToKey(hoveredHex))}
            combatProjection={hoverCombatInfo}
            testId="los-overlay"
          />
        )}
    </>
  );
}
