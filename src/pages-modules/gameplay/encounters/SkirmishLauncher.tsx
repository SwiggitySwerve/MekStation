import React from 'react';

import type { IMapConfiguration } from '@/types/encounter';
import type { IPilot } from '@/types/pilot';
import type { EncounterMission } from '@/types/scenario/BattleMission';
import type {
  ISkirmishLaunchConfig,
  ISkirmishUnitSelection,
} from '@/utils/gameplay/preBattleSessionBuilder';

import {
  DeploymentZonePreview,
  type StartsOnMap,
} from '@/components/gameplay/DeploymentZonePreview';
import { PilotPicker } from '@/components/gameplay/PilotPicker';
import { UnitPicker } from '@/components/gameplay/UnitPicker';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { BV_IMBALANCE_WARNING_THRESHOLD } from '@/utils/gameplay/bvImbalance';
import { computeBvTotals } from '@/utils/gameplay/preBattleSessionBuilder';

/**
 * Per-side cap on units. Phase 1 spec § 2.1 fixes this at 2 per side
 * for the canonical 2v2 skirmish.
 */
export const SLOTS_PER_SIDE = 2;

interface SkirmishLauncherProps {
  encounterId: string;
  mapConfig: IMapConfiguration;
  mission?: EncounterMission;
  pilots: readonly IPilot[];
  playerUnits: readonly ISkirmishUnitSelection[];
  opponentUnits: readonly ISkirmishUnitSelection[];
  onAddPlayerUnit: (selection: ISkirmishUnitSelection) => void;
  onRemovePlayerUnit: (unitId: string) => void;
  onAssignPlayerPilot: (unitId: string, pilot: IPilot | null) => void;
  onAddOpponentUnit: (selection: ISkirmishUnitSelection) => void;
  onRemoveOpponentUnit: (unitId: string) => void;
  onAssignOpponentPilot: (unitId: string, pilot: IPilot | null) => void;
  isLaunching?: boolean;
  /** Where the picked units start on the map. */
  startsOn: StartsOnMap;
  /** The map is drawn elsewhere on the page. */
  hasOwnMap?: boolean;
  /** Stands at the end, for a launch the page's bar is not for. */
  children?: React.ReactNode;
  /** Fights on another map of the same terrain. */
  onNewMap: (mapNumber: number) => void;
}

/**
 * Composes the per-side `UnitPicker` + `PilotPicker` and the
 * `DeploymentZonePreview`. The page has the launch (`useSkirmishCheck`).
 */
export function SkirmishLauncher({
  encounterId,
  mapConfig,
  mission,
  pilots,
  playerUnits,
  opponentUnits,
  onAddPlayerUnit,
  onRemovePlayerUnit,
  onAssignPlayerPilot,
  onAddOpponentUnit,
  onRemoveOpponentUnit,
  onAssignOpponentPilot,
  isLaunching = false,
  startsOn,
  hasOwnMap = false,
  children,
  onNewMap,
}: SkirmishLauncherProps): React.ReactElement {
  const config: ISkirmishLaunchConfig = {
    encounterId,
    mapRadius: mapConfig.radius,
    terrainPreset: mapConfig.terrain,
    player: { units: playerUnits },
    opponent: { units: opponentUnits },
  };

  const bv = computeBvTotals(config);
  const showBvWarning =
    bv.imbalanceRatio > BV_IMBALANCE_WARNING_THRESHOLD &&
    bv.player > 0 &&
    bv.opponent > 0;
  const opponentStronger = bv.opponent > bv.player;

  // Aggregate already-assigned pilot ids across both sides so each
  // PilotPicker can flag duplicates and the caller-side state-mover
  // (`onAssignPlayerPilot` / `onAssignOpponentPilot`) can move rather
  // than duplicate (spec § 3.3).
  const assignedPilotIds = new Set<string>();
  for (const unit of [...playerUnits, ...opponentUnits]) {
    if (unit.pilot) {
      assignedPilotIds.add(unit.pilot.pilotId);
    }
  }

  return (
    <div data-testid="skirmish-launcher">
      <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
        <UnitPicker
          side="player"
          title="Player Force Roster"
          maxUnits={SLOTS_PER_SIDE}
          selectedUnits={playerUnits}
          onAdd={onAddPlayerUnit}
          onRemove={onRemovePlayerUnit}
        />
        <UnitPicker
          side="opponent"
          title="Opponent Force Roster"
          maxUnits={SLOTS_PER_SIDE}
          selectedUnits={opponentUnits}
          onAdd={onAddOpponentUnit}
          onRemove={onRemoveOpponentUnit}
        />
      </div>

      <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
        <PilotPicker
          side="player"
          title="Player Pilot Assignments"
          pilots={pilots}
          units={playerUnits}
          assignedPilotIds={assignedPilotIds}
          onAssignPilot={onAssignPlayerPilot}
        />
        <PilotPicker
          side="opponent"
          title="Opponent Pilot Assignments"
          pilots={pilots}
          units={opponentUnits}
          assignedPilotIds={assignedPilotIds}
          onAssignPilot={onAssignOpponentPilot}
        />
      </div>

      {/* No preview of an unreadable board: it would show open ground. */}
      {!mapConfig.boardError && !hasOwnMap && (
        <DeploymentZonePreview
          size={hexagonOf(mapConfig.radius)}
          preset={mapConfig.terrain}
          mapNumber={mapConfig.mapNumber}
          board={mapConfig.board}
          onNewMap={onNewMap}
          disabled={isLaunching}
          startsOn={startsOn}
          hiddenInformation={mapConfig.hiddenInformation}
          mission={mission}
        />
      )}

      {showBvWarning && (
        <p
          className="rounded-control mb-3 border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-300"
          data-testid="bv-imbalance-warning"
        >
          Total BV imbalance &gt;{' '}
          {Math.round(BV_IMBALANCE_WARNING_THRESHOLD * 100)}% —{' '}
          {opponentStronger ? 'opponent' : 'player'} has the stronger force (
          {bv.player.toLocaleString()} vs {bv.opponent.toLocaleString()} BV).
        </p>
      )}

      {children}
    </div>
  );
}
