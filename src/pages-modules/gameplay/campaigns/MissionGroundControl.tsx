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
import { sizeOf, sizeOfMap } from '@/utils/gameplay/boardShape';
import { boardWords } from '@/utils/gameplay/terrainSummary';

import type { MissionGround } from './missionLaunchPage.helpers';

/** The ground the host chose, in words. */
export function groundWords(
  ground: Exclude<MissionGround, { climate: unknown }>,
): string {
  return 'board' in ground
    ? boardWords(ground.board)
    : titleWords(ground.terrain);
}

interface IGroundChoice {
  readonly ground: MissionGround | null;
  readonly disabled: boolean;
  /** `null` returns to the mission's own ground. */
  readonly onChange: (ground: MissionGround | null) => void;
}

/** The terrains and the board file a host can put in place of the ground. */
export function GroundChoices({
  ground,
  own,
  disabled,
  onChange,
}: IGroundChoice & {
  /** The ground the mission has when the host chooses nothing. */
  readonly own: string;
}): React.ReactElement {
  const board = ground && 'board' in ground ? ground.board : null;
  return (
    <>
      <Select
        id="coop-ground-terrain"
        label="Terrain"
        variant="compact"
        disabled={disabled || !!board}
        value={ground && 'terrain' in ground ? ground.terrain : ''}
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
    </>
  );
}

/** That a loaded board is small for the force; nothing while it is not. */
export function CrowdedNotice({
  ground,
  units,
}: {
  readonly ground: MissionGround | null;
  /** `unitsOnMap`; only the employer's until all players have picked. */
  readonly units: number;
}): React.ReactElement | null {
  return ground &&
    'board' in ground &&
    isCrowded(sizeOf(ground.board), units) ? (
    <Notice tone="warning" className="max-w-xl">
      This board is small for the {plural(units, 'unit')} on your side.
    </Notice>
  ) : null;
}

/** The hidden information a map is drawn with. */
export const fogOf = (hidden: string | undefined) =>
  FOG_DETAILS.find((detail) => detail === hidden);

/** One line where the host of a co-op mission can choose its ground. */
export function MissionGroundControl({
  ground,
  own,
  map,
  mission,
  hidden,
  units,
  disabled,
  onChange,
}: IGroundChoice & {
  readonly own: string;
  /** The map as it is now, with the ground above. */
  readonly map: IMapConfiguration;
  /** What the battle is about; a convoy has a road on the map. */
  readonly mission?: EncounterMission;
  /** The Hidden Information chosen for the mission; empty for off. */
  readonly hidden?: string;
  readonly units: number;
}): React.ReactElement {
  return (
    <>
      <Disclosure
        title={`Ground · ${ground && !('climate' in ground) ? groundWords(ground) : own}`}
        frame="box"
        className="max-w-xl"
        data-testid="coop-mission-ground"
      >
        <div className="space-y-3">
          <GroundChoices {...{ ground, own, disabled, onChange }} />
          <DeploymentZonePreview
            size={sizeOfMap(map)}
            preset={map.terrain}
            mapNumber={map.mapNumber}
            board={map.board}
            mission={mission}
            hiddenInformation={fogOf(hidden)}
            serverStarts="sides"
            enemy
            onNewMap={(mapNumber) =>
              onChange({ terrain: map.terrain, mapNumber })
            }
            disabled={disabled}
          />
        </div>
      </Disclosure>
      <CrowdedNotice ground={ground} units={units} />
    </>
  );
}
