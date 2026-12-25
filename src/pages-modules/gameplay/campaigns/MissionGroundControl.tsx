import { MapBoardControl } from '@/components/gameplay/MapBoardControl';
import { Select } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import { TerrainPreset } from '@/types/encounter';
import { titleWords } from '@/utils/formatting/titleWords';
import { boardWords } from '@/utils/gameplay/terrainSummary';

import type { MissionGround } from './missionLaunchPage.helpers';

/** The host's ground in words; `own` is what the mission has by itself. */
export function groundWords(ground: MissionGround | null, own: string): string {
  if (!ground) return own;
  return 'board' in ground
    ? boardWords(ground.board)
    : titleWords(ground.terrain);
}

/** One line where the host of a co-op mission can choose its ground. */
export function MissionGroundControl({
  ground,
  own,
  disabled,
  onChange,
}: {
  readonly ground: MissionGround | null;
  /** The ground the mission has when the host chooses nothing. */
  readonly own: string;
  readonly disabled: boolean;
  /** `null` returns to the mission's own ground. */
  readonly onChange: (ground: MissionGround | null) => void;
}): React.ReactElement {
  const board = ground && 'board' in ground ? ground.board : null;
  const terrain = ground && 'terrain' in ground ? ground.terrain : '';
  return (
    <Disclosure
      title={`Ground · ${groundWords(ground, own)}`}
      className="border-border-theme-subtle max-w-xl rounded border"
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
      </div>
    </Disclosure>
  );
}
