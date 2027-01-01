/**
 * The ground of a Quick Game: a biome, or a generated map and its landform.
 */
import { useEffect, useState } from 'react';

import type { Landform } from '@/types/battlefield/SiteProfile';
import type { IQuickGameScenarioConfig } from '@/types/quickgame';

import { Select } from '@/components/ui';
import { BiomeType } from '@/types/scenario';
import { LANDFORM_WORDS } from '@/utils/gameplay/battlefield/siteWords';

const BIOME_OPTIONS = Object.values(BiomeType).map((b) => ({
  value: b,
  label: b.charAt(0).toUpperCase() + b.slice(1).replace('_', ' '),
}));

/** The one entry of the biome list that is no biome. */
const GENERATED_MAP = 'generated_map';

const landformLabel = (value: Landform): string =>
  LANDFORM_WORDS[value].replace(/\b\w/g, (letter) => letter.toUpperCase());

/** The landforms a generated map can have; their list comes with the generator. */
function useLandforms(wanted: boolean): readonly Landform[] {
  const [landforms, setLandforms] = useState<readonly Landform[]>([]);
  useEffect(() => {
    if (!wanted) return;
    void import('@/lib/quick-game/quickGameBattlefield')
      .then((maps) => setLandforms(maps.quickGameLandforms()))
      // Any stays; drawing the map on Review says what is wrong.
      .catch(() => undefined);
  }, [wanted]);
  return landforms;
}

export function BiomeControl({
  config,
  setScenarioConfig,
}: {
  readonly config: IQuickGameScenarioConfig | undefined;
  readonly setScenarioConfig: (
    config: Partial<IQuickGameScenarioConfig>,
  ) => void;
}): React.ReactElement {
  const generated = config?.battlefield;
  const landforms = useLandforms(!!generated);
  return (
    <div className="space-y-4">
      <div>
        <label
          className="text-text-theme-secondary mb-2 block text-sm font-normal"
          htmlFor="quick-game-biome"
        >
          Biome (optional)
        </label>
        <Select
          id="quick-game-biome"
          value={generated ? GENERATED_MAP : (config?.biome ?? '')}
          onChange={(e) =>
            setScenarioConfig(
              e.target.value === GENERATED_MAP
                ? { biome: undefined, battlefield: {} }
                : {
                    biome: e.target.value || undefined,
                    battlefield: undefined,
                  },
            )
          }
          options={[
            { value: '', label: 'Random' },
            { value: GENERATED_MAP, label: 'Generated Map' },
            ...BIOME_OPTIONS,
          ]}
        />
      </div>
      {generated && (
        <div>
          <label
            className="text-text-theme-secondary mb-2 block text-sm font-normal"
            htmlFor="quick-game-landform"
          >
            Landform
          </label>
          <Select
            id="quick-game-landform"
            value={generated.landform ?? ''}
            onChange={(e) =>
              setScenarioConfig({
                battlefield: e.target.value
                  ? { landform: e.target.value as Landform }
                  : {},
              })
            }
            options={[
              { value: '', label: 'Any' },
              ...landforms.map((value) => ({
                value,
                label: landformLabel(value),
              })),
            ]}
          />
          <p className="text-text-theme-muted mt-1 text-xs">
            The map is temperate. You see it on the next screen.
          </p>
        </div>
      )}
    </div>
  );
}
