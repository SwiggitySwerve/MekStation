import { useEffect, useId, useMemo, useState } from 'react';

import type {
  IForceReference,
  IImportedBoard,
  IMapConfiguration,
} from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { EncounterMission } from '@/types/scenario/BattleMission';
import type { IBriefedAlly } from '@/utils/gameplay/forceSummaryBuilder';

import { BattleConditionsControls } from '@/components/gameplay/BattleConditionsControls';
import {
  DeploymentZonePreview,
  type StartsOnMap,
} from '@/components/gameplay/DeploymentZonePreview';
import { pickerLook } from '@/components/gameplay/forcePickerLook';
import {
  MAP_RADIUS_SELECT_OPTIONS,
  TERRAIN_PRESET_OPTIONS,
} from '@/components/gameplay/generatedEncounterMap';
import { HiddenInformationSelect } from '@/components/gameplay/HiddenInformationSelect';
import { MapBoardControl } from '@/components/gameplay/MapBoardControl';
import { GeneratedMapChoice } from '@/components/gameplay/mapPicker/GeneratedMapChoice';
import {
  MAP_KINDS,
  type MapKind,
} from '@/components/gameplay/mapPicker/mapKinds';
import { Badge, Card, Notice, Select, TabPanel, Tabs } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import { battleConditions } from '@/constants/scenario/battleConditions';
import { TerrainPreset } from '@/types/encounter';
import { normalizeUnitReferenceSafe } from '@/types/unit/UnitReference';
import { plural } from '@/utils/formatting/plural';
import { titleWords } from '@/utils/formatting/titleWords';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import {
  MINEFIELD_HELP,
  MINEFIELD_OPTIONS,
  minefieldChoiceId,
  minefieldSettingOf,
} from '@/utils/gameplay/minefields/minefieldSetting';
import { mapGroundWords } from '@/utils/gameplay/terrainSummary';

import type { IEncounterMap } from './useEncounterMap';

import {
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
  const { badge, border, text } = pickerLook(side);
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
    <Card className={border} data-testid={`${side}-force-card`}>
      <div className="border-edge-box border-b p-4">
        <div className="flex items-center justify-between">
          <h3 className={`font-semibold ${text}`}>{title}</h3>
          <Badge variant={badge}>
            {forceRef.unitCount} {forceRef.unitCount === 1 ? 'unit' : 'units'}
          </Badge>
        </div>
      </div>

      <div className="p-4">
        <div className="mb-4">
          <p
            className="text-text-theme-primary font-normal"
            data-testid={`${side}-force-name`}
          >
            {name}
          </p>
          <p
            className="text-text-theme-muted mt-1 text-sm whitespace-nowrap"
            data-testid={`${side}-force-bv`}
          >
            {forceRef.totalBV.toLocaleString()} Battle Value
          </p>
        </div>

        {force && force.assignments.length > 0 ? (
          <div className="divided" data-testid={`${side}-unit-list`}>
            {assigned.map((assignment) => (
              <div
                key={assignment.id}
                className="flex flex-wrap items-center justify-between gap-2"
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
                className="flex flex-wrap items-center justify-between gap-2"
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
        <h3 className="text-text-theme-secondary mb-3 text-sm font-semibold">
          Force Balance
        </h3>
        <div className="flex h-4 overflow-hidden rounded-full">
          <div
            className="bg-cyan-500 transition-all duration-500"
            style={{ width: `${playerPercent}%` }}
          />
          <div className="flex-1 bg-red-500" />
        </div>
        <div className="mt-2 flex justify-between text-xs">
          <span className="text-cyan-400">
            Player: {playerBV.toLocaleString()} BV
          </span>
          <span className="text-red-400">
            Opponent: {opponentBV.toLocaleString()} BV
          </span>
        </div>
        {playerBV > 0 && (
          <p className="text-text-theme-secondary mt-2 text-center text-sm">
            The opponent has {((opponentBV / playerBV) * 100).toFixed(0)}% of
            your Battle Value.
          </p>
        )}
      </div>
    </Card>
  );
}

interface MapConfigEditorProps {
  mapConfig: IMapConfiguration;
  onChange: (next: Partial<IMapConfiguration>) => void;
  disabled?: boolean;
  /** Why `disabled` is set, in words. */
  lockReason?: string | null;
  /** Set when no other part of the page draws the map. */
  showMap?: boolean;
  /** Solo operations fight it; they have no hidden information yet. */
  soloOperation?: boolean;
  /** What the battle is about; a convoy has a road on the map. */
  mission?: EncounterMission;
  /** Offers generated maps too, each kind under its tab. */
  map?: IEncounterMap;
  /** Where the picked units start on a generated map. */
  startsOn?: StartsOnMap;
}

export function MapConfigEditor({
  mapConfig,
  onChange,
  disabled = false,
  lockReason = null,
  showMap = false,
  soloOperation = false,
  mission,
  map,
  startsOn,
}: MapConfigEditorProps): React.ReactElement {
  const reasonId = useId();
  const lock = {
    className: 'min-w-0',
    disabled,
    'aria-describedby': lockReason ? reasonId : undefined,
  };
  const width = mapConfig.radius * 2 + 1;
  const shows = (kind: MapKind) => !map || map.kind === kind;
  // `null`, not absent: an update keeps every key it does not name.
  const setBoard =
    map?.setBoard ??
    ((board: IImportedBoard | null) =>
      onChange(board ? { board, radius: board.radius } : { board }));
  const locked = lockReason && (
    <p id={reasonId} className="text-text-theme-secondary min-w-0 text-xs">
      {lockReason}
    </p>
  );
  const ground = (
    <>
      {/* A loaded board decides the size and the terrain. */}
      {shows('preset') && !(map ? map.board : mapConfig.board) && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* An unreadable board keeps its radius; another terrain removes it. */}
          {!mapConfig.boardError && (
            <Select
              label="Hex Radius"
              id="map-radius-select"
              data-testid="map-radius-select"
              value={mapConfig.radius}
              disabled={disabled}
              onChange={(e) => onChange({ radius: Number(e.target.value) })}
              options={MAP_RADIUS_SELECT_OPTIONS}
            />
          )}
          <Select
            label="Terrain Preset"
            id="terrain-preset-select"
            data-testid="terrain-preset-select"
            value={mapConfig.terrain}
            disabled={disabled}
            onChange={(e) =>
              onChange({ terrain: e.target.value as TerrainPreset })
            }
            options={TERRAIN_PRESET_OPTIONS}
          />
        </div>
      )}
      {shows('board') && (
        <div className={map ? undefined : 'mt-4'}>
          {!map && (
            <h4 className="text-text-theme-secondary mb-2 text-sm font-semibold">
              Map Board
            </h4>
          )}
          <div className="flex items-center gap-3">
            {/* As wide as its button; the reason beside it takes the rest. */}
            <fieldset {...lock} className="min-w-min">
              <MapBoardControl
                board={map ? map.board : mapConfig.board}
                unusable={!!mapConfig.boardError}
                disabled={disabled}
                onChange={setBoard}
              />
            </fieldset>
            {!map && locked}
          </div>
          {showMap && !mapConfig.boardError && (
            <Disclosure title="Map" frame="line" className="mt-3">
              <fieldset {...lock}>
                <DeploymentZonePreview
                  size={hexagonOf(mapConfig.radius)}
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
              </fieldset>
            </Disclosure>
          )}
        </div>
      )}
      {map?.kind === 'generated' && (
        <GeneratedMapChoice
          map={map}
          disabled={disabled}
          battle={{
            startsOn,
            hiddenInformation: mapConfig.hiddenInformation,
            mission,
          }}
        />
      )}
    </>
  );

  return (
    <Card className="mb-6" data-testid="map-config-editor">
      <div className="p-4">
        <h3 className="text-text-theme-secondary mb-3 text-sm font-semibold">
          Battlefield
        </h3>
        <Notice className="mb-3">{mapConfig.boardError}</Notice>
        {/* What the fields below do not say: its width, and who starts where. */}
        <p
          className="text-text-theme-secondary mb-3 text-sm"
          data-testid="map-info-card"
        >
          {width}x{width} hexes, {mapGroundWords(mapConfig)}. You start in the{' '}
          {mapConfig.playerDeploymentZone}, the opponent in the{' '}
          {mapConfig.opponentDeploymentZone}.
        </p>
        {map ? (
          <>
            <Tabs
              idBase="encounter-map"
              label="Kind of map"
              // On a phone the three stand side by side, none cut off.
              className="mb-4 max-sm:-mx-4 max-sm:[&>button]:px-2"
              tabs={MAP_KINDS}
              active={map.kind}
              onChange={(kind) => {
                if (!disabled) map.choose(kind);
              }}
            />
            <TabPanel idBase="encounter-map" active={map.kind}>
              {locked && <div className="mb-3">{locked}</div>}
              {map.aside && (
                <p className="text-text-theme-primary mb-3 text-sm">
                  {map.aside} is set aside. Load Board brings it back until you
                  leave this page.
                </p>
              )}
              {ground}
            </TabPanel>
          </>
        ) : (
          ground
        )}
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
