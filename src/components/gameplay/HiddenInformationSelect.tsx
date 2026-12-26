import type { FogDetail } from '@/types/gameplay/FogView';

import { Select } from '@/components/ui';
import {
  HIDDEN_INFORMATION_OPTIONS,
  HIDDEN_INFORMATION_SOLO_HELP,
  hiddenInformationOf,
} from '@/utils/gameplay/hiddenInformation';

/**
 * Hides the enemy in a battle against the computer. Off by default; what it
 * means is said once it is on.
 */
export function HiddenInformationSelect({
  value,
  disabled,
  onChange,
}: {
  readonly value: FogDetail | null | undefined;
  readonly disabled?: boolean;
  /** Gets nothing when it is turned off. */
  readonly onChange: (value: FogDetail | undefined) => void;
}): React.ReactElement {
  return (
    <Select
      id="hidden-information"
      label="Hidden Information"
      description={
        value && <span className="text-xs">{HIDDEN_INFORMATION_SOLO_HELP}</span>
      }
      value={value ?? ''}
      disabled={disabled}
      onChange={(event) =>
        onChange(hiddenInformationOf(event.target.value).fogDetail)
      }
      options={[...HIDDEN_INFORMATION_OPTIONS]}
    />
  );
}
