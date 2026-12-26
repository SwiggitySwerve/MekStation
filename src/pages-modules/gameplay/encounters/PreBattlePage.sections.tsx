import { useEffect, useMemo, useState } from 'react';

import type { IForceReference, IMapConfiguration } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { EncounterMission } from '@/types/scenario/BattleMission';
import type { IBriefedAlly } from '@/utils/gameplay/forceSummaryBuilder';

import { BattleConditionsControls } from '@/components/gameplay/BattleConditionsControls';
import { DeploymentZonePreview } from '@/components/gameplay/DeploymentZonePreview';
import { MAP_RADIUS_OPTIONS } from '@/components/gameplay/generatedEncounterMap';
import { HiddenInformationSelect } from '@/components/gameplay/HiddenInformationSelect';
import { MapBoardControl } from '@/components/gameplay/MapBoardControl';
import { Badge, Card, Select } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import {
  battleConditions,
  describeBattleConditions,
} from '@/constants/scenario/battleConditions';
import { TerrainPreset } from '@/types/encounter';
import { normalizeUnitReferenceSafe } from '@/types/unit/UnitReference';
import { plural } from '@/utils/formatting/plural';
import { titleWords } from '@/utils/formatting/titleWords';
import {
  MINEFIELD_HELP,
  MINEFIELD_OPTIONS,
  minefieldChoiceId,
  minefieldSettingOf,
} from '@/utils/gameplay/minefields/minefieldSetting';

import { settingLabel } from './settingLabel';
import {
  ArrivalNote,
  SlotArrival,
  SlotOnGround,
  type SlotArrivals,
  type SlotsOnGround,
} from './SlotArrival';
import { rideOf, SlotRide, type SlotRides } from './SlotRide';

function resolveAssignedUnitName(
  unitNameByRef: ReadonlyMap<string, string>,
  unitId: string | null,
): string | undefined {
  if (!unitId) {
    return undefined;
  }
  const direct = unitNameByRef.get(unitId);
  if (direct !== undefined) {
    return direct;
  }
  const canonicalRef = normalizeUnitReferenceSafe(unitId);
  return canonicalRef ? unitNameByRef.get(canonicalRef) : undefined;
}

function useCanonicalUnitNameById(
  force: IForce | undefined,
): ReadonlyMap<string, string> {
  const assignedUnitRefs = useMemo(() => {
    const refs = new Set<string>();
    for (const assignment of force?.assignments ?? []) {
      if (!assignment.unitId) {
        continue;
      }
      const canonicalRef = normalizeUnitReferenceSafe(assignment.unitId);
      if (canonicalRef) {
        refs.add(canonicalRef);
      }
    }
    return Array.from(refs);
  }, [force]);
  const assignedUnitKey = JSON.stringify(assignedUnitRefs);
  const [unitNameById, setUnitNameById] = useState<ReadonlyMap<string, string>>(
    new Map(),
  );

  useEffect(() => {
    const requestedUnitRefs = JSON.parse(assignedUnitKey) as string[];
    if (requestedUnitRefs.length === 0) {
      setUnitNameById(new Map());
      return;
    }

    let cancelled = false;
    const loadUnitNames = async () => {
      const { unitSearchService } =
        await import('@/services/units/UnitSearchService');
      const labels = await unitSearchService.getLabels(requestedUnitRefs);
      if (cancelled) return;
      setUnitNameById(
        new Map(
          Array.from(labels, ([ref, { name }]) => [ref, name] as const).filter(
            ([, name]) => name.trim().length > 0,
          ),
        ),
      );
    };
    loadUnitNames().catch(() => {
      if (!cancelled) setUnitNameById(new Map());
    });
    return () => {
      cancelled = true;
    };
  }, [assignedUnitKey]);

  return unitNameById;
}

/** The slot holds an aircraft, by the family its reference names. */
const isAircraft = (unitId: string | null): boolean =>
  normalizeUnitReferenceSafe(unitId ?? '')?.startsWith('aerospace:') === true;

interface ForceCardProps extends SlotArrivals, SlotsOnGround, SlotRides {
  title: string;
  /** The force's name beside its encounter; the stored one repeats the mission. */
  name: string | undefined;
  forceRef: IForceReference;
  force: IForce | undefined;
  side: 'player' | 'opponent';
  /** Units the employer sends; `forceRef` counts them. */
  allies?: readonly IBriefedAlly[];
}

export function ForceCard({
  title,
  name,
  forceRef,
  force,
  side,
  arrivals,
  onArrivals,
  onGround,
  onOnGround,
  aboard,
  rides,
  onAboard,
  allies = [],
}: ForceCardProps): React.ReactElement {
  const isOpponent = side === 'opponent';
  const accentColor = isOpponent ? 'red' : 'cyan';
  const unitNameById = useCanonicalUnitNameById(force);
  const assigned = (force?.assignments ?? [])
    .filter((assignment) => assignment.unitId)
    .map((assignment) => ({
      ...assignment,
      name:
        resolveAssignedUnitName(unitNameById, assignment.unitId) ??
        `Slot ${assignment.slot}`,
    }));
  // Two vehicles of one design are told apart by their slots.
  const nameOf = (slotId: string): string => {
    const slot = assigned.find(({ id }) => id === slotId);
    if (!slot) return '';
    return assigned.filter(({ name }) => name === slot.name).length > 1
      ? `${slot.name} (Slot ${slot.slot})`
      : slot.name;
  };

  return (
    <Card
      className={`border-${accentColor}-500/30`}
      data-testid={`${side}-force-card`}
    >
      <div className="border-border-theme border-b p-4">
        <div className="flex items-center justify-between">
          <h3
            className={`font-medium ${isOpponent ? 'text-red-400' : 'text-cyan-400'}`}
          >
            {title}
          </h3>
          <Badge variant={isOpponent ? 'red' : 'cyan'}>
            {forceRef.unitCount} {forceRef.unitCount === 1 ? 'unit' : 'units'}
          </Badge>
        </div>
      </div>

      <div className="p-4">
        <div className="mb-4">
          <p
            className="text-text-theme-primary font-medium"
            data-testid={`${side}-force-name`}
          >
            {name}
          </p>
          <p
            className="text-text-theme-muted mt-1 text-sm"
            data-testid={`${side}-force-bv`}
          >
            {forceRef.totalBV.toLocaleString()} Battle Value
          </p>
        </div>

        {force && force.assignments.length > 0 ? (
          <div className="space-y-2" data-testid={`${side}-unit-list`}>
            {assigned.map((assignment) => (
              <div
                key={assignment.id}
                className="bg-surface-raised border-border-theme-subtle flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2"
              >
                <div className="text-text-theme-primary min-w-0 flex-1 text-sm">
                  {assignment.name}
                  {assignment.pilotId && (
                    <span
                      className="text-text-theme-muted ml-2 text-xs"
                      data-testid="pilot-assignment-indicator"
                    >
                      (pilot assigned)
                    </span>
                  )}
                </div>
                <div className="text-text-theme-muted text-xs">
                  {titleWords(assignment.position)}
                </div>
                <SlotRide
                  slotId={assignment.id}
                  unitName={assignment.name}
                  nameOf={nameOf}
                  aboard={aboard}
                  rides={rides}
                  onAboard={onAboard}
                />
                {rideOf(assignment.id, { aboard, rides }) === undefined && (
                  <SlotArrival
                    slotId={assignment.id}
                    unitName={assignment.name}
                    arrivals={arrivals}
                    onArrivals={onArrivals}
                  />
                )}
                {isAircraft(assignment.unitId) && (
                  <SlotOnGround
                    slotId={assignment.id}
                    onGround={onGround}
                    onOnGround={onOnGround}
                  />
                )}
              </div>
            ))}
            {allies.map(({ name, battleValue }, index) => (
              <div
                key={`${name}-${index}`}
                data-testid="ally-row"
                className="border-border-theme flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed p-2"
              >
                <div className="text-text-theme-primary min-w-0 flex-1 text-sm">
                  {name}
                  <span className="text-text-theme-muted block text-xs">
                    Employer, played by the computer
                  </span>
                </div>
                <div className="text-text-theme-muted text-xs">
                  {battleValue.toLocaleString()} BV
                </div>
              </div>
            ))}
            {onArrivals && <ArrivalNote />}
          </div>
        ) : (
          <p className="text-text-theme-muted text-sm">
            {plural(forceRef.unitCount, 'unit')} assigned
          </p>
        )}
      </div>
    </Card>
  );
}

interface BVComparisonProps {
  playerBV: number;
  opponentBV: number;
}

export function BVComparison({
  playerBV,
  opponentBV,
}: BVComparisonProps): React.ReactElement {
  const totalBV = playerBV + opponentBV;
  const playerPercent = totalBV > 0 ? (playerBV / totalBV) * 100 : 50;

  return (
    <Card className="bg-surface-raised/50" data-testid="bv-comparison">
      <div className="p-4">
        <h3 className="text-text-theme-secondary mb-3 text-sm font-medium">
          Force Balance
        </h3>
        <div className="bg-surface-raised relative h-4 overflow-hidden rounded-full">
          <div
            className="absolute inset-y-0 left-0 bg-cyan-500 transition-all duration-500"
            style={{ width: `${playerPercent}%` }}
          />
        </div>
        <div className="mt-2 flex justify-between text-xs">
          <span className="text-cyan-400">
            Player: {playerBV.toLocaleString()} BV
          </span>
          <span className="text-red-400">
            Opponent: {opponentBV.toLocaleString()} BV
          </span>
        </div>
        {totalBV > 0 && (
          <p className="text-text-theme-muted mt-2 text-center text-xs">
            Ratio:{' '}
            {playerBV > 0 ? ((opponentBV / playerBV) * 100).toFixed(0) : '∞'}%
            opponent vs player
          </p>
        )}
      </div>
    </Card>
  );
}

interface BattlefieldCardProps {
  mapConfig: IMapConfiguration;
}

export function BattlefieldCard({
  mapConfig,
}: BattlefieldCardProps): React.ReactElement {
  return (
    <Card className="mb-6" data-testid="map-info-card">
      <div className="p-4">
        <h3 className="text-text-theme-secondary mb-3 text-sm font-medium">
          Battlefield
        </h3>
        <div className="grid grid-cols-3 gap-4 text-sm">
          <div>
            <p className="text-text-theme-muted">Map Size</p>
            <p className="text-text-theme-primary">
              {mapConfig.radius * 2 + 1}x{mapConfig.radius * 2 + 1} hex grid
            </p>
          </div>
          <div>
            <p className="text-text-theme-muted">Terrain</p>
            {mapConfig.board ? (
              <p className="text-text-theme-primary">
                MegaMek board: {mapConfig.board.name}
              </p>
            ) : (
              <p className="text-text-theme-primary">
                {settingLabel(mapConfig.terrain)}
              </p>
            )}
          </div>
          <div>
            <p className="text-text-theme-muted">Deployment</p>
            <p className="text-text-theme-primary capitalize">
              {mapConfig.playerDeploymentZone} vs{' '}
              {mapConfig.opponentDeploymentZone}
            </p>
          </div>
          <div className="col-span-3">
            <p className="text-text-theme-muted">Conditions</p>
            <p className="text-text-theme-primary">
              {describeBattleConditions(mapConfig.conditions)}
            </p>
          </div>
        </div>
      </div>
    </Card>
  );
}

/**
 * Per `add-skirmish-setup-ui` tasks 4 + 5: interactive editor for the
 * battlefield's hex radius and terrain preset. Surfaces the existing
 * encounter `mapConfig` as a controlled form and emits changes via
 * `onChange` so the parent can persist via `useEncounterStore.updateEncounter`.
 *
 * Discrete radius options are 5 / 8 / 12 / 17 (canonical sizes per the
 * roadmap; default 8 = 17×17 hex grid). Terrain presets are loaded
 * from the `TerrainPreset` enum so adding a new preset there
 * automatically surfaces here.
 */
interface MapConfigEditorProps {
  mapConfig: IMapConfiguration;
  onChange: (next: Partial<IMapConfiguration>) => void;
  disabled?: boolean;
  /** Set when no other part of the page draws the map. */
  showMap?: boolean;
  /** Solo operations fight it; they have no hidden information yet. */
  soloOperation?: boolean;
  /** What the battle is about; a convoy has a road on the map. */
  mission?: EncounterMission;
}

export function MapConfigEditor({
  mapConfig,
  onChange,
  disabled = false,
  showMap = false,
  soloOperation = false,
  mission,
}: MapConfigEditorProps): React.ReactElement {
  const hexCount = (radius: number) => 1 + 3 * radius * (radius + 1);

  return (
    <Card className="mb-6" data-testid="map-config-editor">
      <div className="p-4">
        <h3 className="text-text-theme-secondary mb-3 text-sm font-medium">
          Battlefield Configuration
        </h3>
        {/* A loaded board decides the size and the terrain. */}
        {!mapConfig.board && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Select
              label="Hex Radius"
              id="map-radius-select"
              data-testid="map-radius-select"
              value={mapConfig.radius}
              disabled={disabled}
              onChange={(e) => onChange({ radius: Number(e.target.value) })}
              options={MAP_RADIUS_OPTIONS.map((r) => ({
                value: String(r),
                label: `${r} (${hexCount(r)} hexes)`,
              }))}
            />
            <Select
              label="Terrain Preset"
              id="terrain-preset-select"
              data-testid="terrain-preset-select"
              value={mapConfig.terrain}
              disabled={disabled}
              onChange={(e) =>
                onChange({ terrain: e.target.value as TerrainPreset })
              }
              options={Object.values(TerrainPreset).map((preset) => ({
                value: preset,
                label: settingLabel(preset),
              }))}
            />
          </div>
        )}
        <div className="mt-4">
          <h4 className="text-text-theme-secondary mb-2 text-sm font-medium">
            Map Board
          </h4>
          <MapBoardControl
            board={mapConfig.board}
            disabled={disabled}
            // `null`, not absent: an update keeps every key it does not name.
            onChange={(board) =>
              onChange(board ? { board, radius: board.radius } : { board })
            }
          />
          {showMap && (
            <Disclosure
              title="Map"
              className="border-border-theme-subtle mt-3 max-w-xl rounded border"
            >
              <DeploymentZonePreview
                radius={mapConfig.radius}
                preset={mapConfig.terrain}
                mapNumber={mapConfig.mapNumber}
                board={mapConfig.board}
                mission={mission}
                hiddenInformation={
                  soloOperation ? null : mapConfig.hiddenInformation
                }
                onNewMap={(mapNumber) => onChange({ mapNumber })}
                disabled={disabled}
              />
            </Disclosure>
          )}
        </div>
        <div className="mt-4">
          <Select
            label="Minefields"
            id="minefields-select"
            data-testid="minefields-select"
            description={MINEFIELD_HELP}
            value={minefieldChoiceId(mapConfig.minefields)}
            disabled={disabled}
            // `null`, not absent: an update keeps every key it does not name.
            onChange={(e) =>
              onChange({
                minefields: minefieldSettingOf(e.target.value) ?? null,
              })
            }
            options={[...MINEFIELD_OPTIONS]}
          />
        </div>
        {!soloOperation && (
          <div className="mt-4">
            <HiddenInformationSelect
              value={mapConfig.hiddenInformation}
              disabled={disabled}
              onChange={(chosen) =>
                onChange({ hiddenInformation: chosen ?? null })
              }
            />
          </div>
        )}
        <div className="mt-4">
          <BattleConditionsControls
            conditions={mapConfig.conditions}
            disabled={disabled}
            onChange={(chosen) =>
              onChange({ conditions: battleConditions(chosen) })
            }
          />
        </div>
      </div>
    </Card>
  );
}
