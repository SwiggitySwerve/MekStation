import type { IQuickGameScenarioConfig } from '@/types/quickgame';

import { Select } from '@/components/ui';
import {
  HIDDEN_INFORMATION_OPTIONS,
  HIDDEN_INFORMATION_SOLO_HELP,
  hiddenInformationOf,
} from '@/utils/gameplay/hiddenInformation';

interface HiddenInformationControlProps {
  readonly config: IQuickGameScenarioConfig | undefined;
  readonly setScenarioConfig: (
    config: Partial<IQuickGameScenarioConfig>,
  ) => void;
}

/** Off by default. What it means is said once it is on. */
export function HiddenInformationControl({
  config,
  setScenarioConfig,
}: HiddenInformationControlProps): React.ReactElement {
  const chosen = config?.hiddenInformation ?? '';
  return (
    <Select
      id="quick-game-hidden-information"
      label="Hidden Information"
      description={
        chosen && (
          <span className="text-xs">{HIDDEN_INFORMATION_SOLO_HELP}</span>
        )
      }
      value={chosen}
      onChange={(event) =>
        setScenarioConfig({
          hiddenInformation: hiddenInformationOf(event.target.value).fogDetail,
        })
      }
      options={[...HIDDEN_INFORMATION_OPTIONS]}
    />
  );
}
