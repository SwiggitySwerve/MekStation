import type { IMapConfiguration } from '@/types/encounter';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import { DeploymentZonePreview } from '@/components/gameplay/DeploymentZonePreview';
import { MapBoardControl } from '@/components/gameplay/MapBoardControl';
import { Notice, Select } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import { isCrowded } from '@/lib/campaign/encounter/buildEncounterFromScenario';
import { TerrainPreset } from '@/types/encounter';
import { FOG_DETAILS } from '@/types/gameplay/FogView';
import { plural } from '@/utils/formatting/plural';
import { titleWords } from '@/utils/formatting/titleWords';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { boardWords } from '@/utils/gameplay/terrainSummary';

import type { MissionGround } from './missionLaunchPage.helpers';

/** The ground the host chose, in words. */
export function groundWords(ground: MissionGround): string {
  return 'board' in ground
    ? boardWords(ground.board)
    : titleWords(ground.terrain);
}

/** One line where the host of a co-op mission can choose its ground. */
export function MissionGroundControl({
  ground,
  own,
  map,
  mission,
  hidden,
  atSite,
  units,
  disabled,
  onChange,
}: {
  readonly ground: MissionGround | null;
  /** The ground the mission has when the host chooses nothing. */
  readonly own: string;
  /** The map as it is now, with the ground above. */
  readonly map: IMapConfiguration;
  /** What the battle is about; a convoy has a road on the map. */
  readonly mission?: EncounterMission;
  /** The Hidden Information chosen for the mission; empty for off. */
  readonly hidden?: string;
  /** The battle has a map of its own site, made at launch. */
  readonly atSite?: boolean;
  /** `unitsOnMap`; only the employer's until all players have picked. */
  readonly units: number;
  readonly disabled: boolean;
  /** `null` returns to the mission's own ground. */
  readonly onChange: (ground: MissionGround | null) => void;
}): React.ReactElement {
  const board = ground && 'board' in ground ? ground.board : null;
  const terrain = ground && 'terrain' in ground ? ground.terrain : '';
  return (
    <>
      <Disclosure
        title={`Ground · ${ground ? groundWords(ground) : own}`}
        frame="box"
        className="max-w-xl"
        data-testid="coop-mission-ground"
      >
        <div className="space-y-3">
          <Select
            id="coop-ground-terrain"
            label="Terrain"
            variant="compact"
            disabled={disabled || !!board}
            value={terrain}
            onChange={(event) =>
              onChange(
                event.target.value
                  ? { terrain: event.target.value as TerrainPreset }
                  : null,
              )
            }
            options={[
              { value: '', label: `From the Mission (${own})` },
              ...Object.values(TerrainPreset).map((value) => ({
                value,
                label: titleWords(value),
              })),
            ]}
          />
          <MapBoardControl
            board={board}
            disabled={disabled}
            onChange={(next) => onChange(next && { board: next })}
          />
          {atSite && !ground ? (
            <p className="text-text-theme-secondary text-sm">
              The map of this site is made when the mission launches.
            </p>
          ) : (
            <DeploymentZonePreview
              size={hexagonOf(map.radius)}
              preset={map.terrain}
              mapNumber={map.mapNumber}
              board={map.board}
              mission={mission}
              hiddenInformation={FOG_DETAILS.find(
                (detail) => detail === hidden,
              )}
              serverStarts="sides"
              onNewMap={(mapNumber) =>
                onChange({ terrain: map.terrain, mapNumber })
              }
              disabled={disabled}
            />
          )}
        </div>
      </Disclosure>
      {board && isCrowded(board.radius, units) && (
        <Notice tone="warning" className="max-w-xl">
          This board is small for the {plural(units, 'unit')} on your side.
        </Notice>
      )}
    </>
  );
}
