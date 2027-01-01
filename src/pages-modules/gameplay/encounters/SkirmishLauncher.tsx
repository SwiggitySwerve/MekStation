import React, { useId } from 'react';

import type { IMapConfiguration } from '@/types/encounter';
import type { IPilot } from '@/types/pilot';
import type { EncounterMission } from '@/types/scenario/BattleMission';
import type {
  ISkirmishLaunchConfig,
  ISkirmishUnitSelection,
} from '@/utils/gameplay/preBattleSessionBuilder';

import { DeploymentZonePreview } from '@/components/gameplay/DeploymentZonePreview';
import { PilotPicker } from '@/components/gameplay/PilotPicker';
import { UnitPicker } from '@/components/gameplay/UnitPicker';
import { Button } from '@/components/ui';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { BV_IMBALANCE_WARNING_THRESHOLD } from '@/utils/gameplay/bvImbalance';
import {
  computeBvTotals,
  getSkirmishConfigError,
} from '@/utils/gameplay/preBattleSessionBuilder';

import { CHANGE_BEING_SAVED } from './battleStartHold';
import { useSkirmishStarts } from './useSkirmishStarts';

/**
 * Per-side cap on units. Phase 1 spec § 2.1 fixes this at 2 per side
 * for the canonical 2v2 skirmish.
 */
const SLOTS_PER_SIDE = 2;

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
  onLaunch: (config: ISkirmishLaunchConfig) => void;
  isLaunching?: boolean;
  /** A setting is still being saved: a battle would start with the old one. */
  isSaving?: boolean;
  /** Why no battle can start and no setting change now, in words. */
  lockReason?: string | null;
  /** Why the last skirmish did not start, beside its button. */
  failure?: React.ReactNode;
  /** Fights on another map of the same terrain. */
  onNewMap: (mapNumber: number) => void;
}

/**
 * Composes the per-side `UnitPicker` + `PilotPicker`, the
 * `DeploymentZonePreview`, and the validated "Launch Skirmish" button.
 *
 * Validation is performed by `getSkirmishConfigError` so the inline
 * message and the button-disabled state share a single source of truth
 * (spec § 8.1, § 8.2).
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
  onLaunch,
  isLaunching = false,
  isSaving = false,
  lockReason = null,
  failure,
  onNewMap,
}: SkirmishLauncherProps): React.ReactElement {
  const config: ISkirmishLaunchConfig = {
    encounterId,
    mapRadius: mapConfig.radius,
    terrainPreset: mapConfig.terrain,
    player: { units: playerUnits },
    opponent: { units: opponentUnits },
  };

  const reasonId = useId();
  const startsOn = useSkirmishStarts(
    playerUnits,
    opponentUnits,
    SLOTS_PER_SIDE,
    mapConfig.hiddenInformation,
  );
  const validationError = getSkirmishConfigError(config);
  const reason =
    lockReason ?? validationError ?? (isSaving ? CHANGE_BEING_SAVED : null);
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

      {/* A narrow map, so that it and the button fit one screen. */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* No preview of an unreadable board: it would show open ground. */}
        {!mapConfig.boardError && (
          <fieldset
            className="w-full max-w-xl min-w-0"
            disabled={isLaunching || !!lockReason}
            aria-describedby={lockReason ? reasonId : undefined}
          >
            <DeploymentZonePreview
              size={hexagonOf(mapConfig.radius)}
              preset={mapConfig.terrain}
              mapNumber={mapConfig.mapNumber}
              board={mapConfig.board}
              onNewMap={onNewMap}
              disabled={isLaunching || !!lockReason}
              startsOn={startsOn}
              hiddenInformation={mapConfig.hiddenInformation}
              mission={mission}
            />
          </fieldset>
        )}

        <div className="flex min-w-0 flex-col items-start gap-3">
          {showBvWarning && (
            <p
              className="rounded-control border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-300"
              data-testid="bv-imbalance-warning"
            >
              Total BV imbalance &gt;{' '}
              {Math.round(BV_IMBALANCE_WARNING_THRESHOLD * 100)}% —{' '}
              {opponentStronger ? 'opponent' : 'player'} has the stronger force
              ({bv.player.toLocaleString()} vs {bv.opponent.toLocaleString()}{' '}
              BV).
            </p>
          )}

          {failure}
          {reason && (
            <p
              id={reasonId}
              // The button already shows a skirmish that starts from here.
              className={
                isLaunching
                  ? 'sr-only'
                  : 'text-text-theme-secondary min-w-0 text-sm'
              }
              data-testid={
                reason === validationError
                  ? 'skirmish-validation-error'
                  : 'skirmish-hold-reason'
              }
            >
              {reason}
            </p>
          )}
          <Button
            type="button"
            isLoading={isLaunching}
            disabled={reason !== null}
            aria-describedby={reason ? reasonId : undefined}
            onClick={() => onLaunch(config)}
            data-testid="launch-skirmish-btn"
          >
            {isLaunching ? 'Launching…' : 'Launch Skirmish'}
          </Button>
        </div>
      </div>
    </div>
  );
}
