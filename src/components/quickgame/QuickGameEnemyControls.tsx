/** Who a Quick Game is fought against: the era, then a faction of that era. */
import type { IQuickGameScenarioConfig } from '@/types/quickgame';

import { Select } from '@/components/ui';
import {
  ENEMY_ERA_OPTIONS,
  enemyFactionsForEra,
} from '@/constants/scenario/rats';
import { resolveQuickGameEnemy } from '@/lib/quick-game/quickGameEnemyFaction';
import { Era } from '@/types/temporal/Era';

interface ScenarioControlProps {
  readonly config: IQuickGameScenarioConfig | undefined;
  readonly setScenarioConfig: (
    config: Partial<IQuickGameScenarioConfig>,
  ) => void;
}

/** Changing the era also stores the faction the new era leaves selected. */
function EraControl({
  config,
  setScenarioConfig,
}: ScenarioControlProps): React.ReactElement {
  return (
    <div>
      <label
        className="text-text-theme-secondary mb-2 block text-sm font-medium"
        htmlFor="quick-game-era"
      >
        Era
      </label>
      <Select
        id="quick-game-era"
        value={resolveQuickGameEnemy(config).era}
        onChange={(e) => {
          const era = e.target.value as Era;
          const { faction } = resolveQuickGameEnemy({ ...config, era });
          setScenarioConfig({ era, enemyFaction: faction });
        }}
        options={[...ENEMY_ERA_OPTIONS]}
      />
    </div>
  );
}

/** Choosing a faction also stores the era it was chosen in. */
function FactionControl({
  config,
  setScenarioConfig,
}: ScenarioControlProps): React.ReactElement {
  const { faction, era } = resolveQuickGameEnemy(config);

  return (
    <div>
      <label
        className="text-text-theme-secondary mb-2 block text-sm font-medium"
        htmlFor="quick-game-enemy-faction"
      >
        Enemy Faction
      </label>
      <Select
        id="quick-game-enemy-faction"
        value={faction}
        onChange={(e) =>
          setScenarioConfig({ era, enemyFaction: e.target.value })
        }
        options={[...enemyFactionsForEra(era)]}
      />
    </div>
  );
}

/** The Era and Enemy Faction choices of the scenario setup. */
export function EnemyControls(props: ScenarioControlProps): React.ReactElement {
  return (
    <>
      <EraControl {...props} />
      <FactionControl {...props} />
    </>
  );
}
